import { AppError, RobotAddressExistsError } from "../errors/appErrors.js";
import { parseAddressInput, type RobotService, type RobotWithBasicInfo } from "./robotService.js";
import type { StoredRobotData } from "../types/robot.js";

const UTF8_BOM = "\uFEFF";
const NAME_MAX_LENGTH = 128;
const HOST_MAX_LENGTH = 256;
const FRONTEND_PLACEHOLDER = "...";

export const CSV_MAX_FILE_BYTES = 1024 * 1024;
export const CSV_MAX_DATA_ROWS = 1000;

export type SkippedRobotRowCode =
  | "INVALID_COLUMN_COUNT"
  | "INVALID_NAME"
  | "INVALID_ADDRESS"
  | "INVALID_PORT"
  | "DUPLICATE_ADDRESS";

export interface ImportedRobotRow {
  row: number;
  robot: StoredRobotData;
}

export interface SkippedRobotRow {
  row: number;
  code: SkippedRobotRowCode;
  message: string;
}

export interface RobotCsvImportResult {
  ok: true;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  imported: ImportedRobotRow[];
  skipped: SkippedRobotRow[];
}

export interface CsvRecord {
  row: number;
  cells: string[];
}

export class RobotCsvError extends AppError {
  constructor(code: string, message: string, statusCode: 400 | 404 | 500 = 400) {
    super(code, message, statusCode);
    this.name = "RobotCsvError";
  }
}

const REQUIRED_HEADERS = ["robot name", "ip"] as const;

const KNOWN_HEADERS = new Set<string>([
  "robot name",
  "ip",
  "port",
  "model",
  "robot sn",
  "thingid",
  "vendorid",
  "productid",
  "mainboard sn",
  "mainboard id",
  "main som sn",
  "l4t",
  "movebase",
  "ggr",
]);

interface OptionalColumn {
  header: string;
  select: (robot: RobotWithBasicInfo) => string | undefined;
}

const OPTIONAL_COLUMNS: OptionalColumn[] = [
  { header: "Model", select: (robot) => robot.basicInfo?.model },
  { header: "Robot SN", select: (robot) => robot.basicInfo?.robotSn },
  { header: "ThingId", select: (robot) => robot.basicInfo?.thingsId },
  { header: "VendorId", select: (robot) => robot.basicInfo?.vendorId },
  { header: "ProductId", select: (robot) => robot.basicInfo?.productId },
  { header: "Mainboard SN", select: (robot) => robot.basicInfo?.mainBoardSn },
  { header: "Mainboard ID", select: (robot) => robot.basicInfo?.mainBoardId },
  { header: "Main SOM SN", select: (robot) => robot.basicInfo?.mainSomSn },
  { header: "L4T", select: (robot) => robot.softwareInfo?.l4tVersion },
  { header: "Movebase", select: (robot) => robot.softwareInfo?.movebaseVersion },
  { header: "GGR", select: (robot) => robot.softwareInfo?.ggrVersion },
];

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase();
}

function invalidCsv(message: string): RobotCsvError {
  return new RobotCsvError("INVALID_CSV", message, 400);
}

function decodeUtf8(content: Buffer): string {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  return decoder.decode(content);
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Serializes rows using RFC 4180 style escaping and CRLF record separators.
 * The UTF-8 BOM is added by the callers so template and export share one format.
 */
export function serializeCsv(headers: string[], rows: string[][]): string {
  const lines = [headers, ...rows].map((cells) => cells.map(escapeCsvCell).join(","));
  return `${lines.join("\r\n")}\r\n`;
}

/**
 * Parses UTF-8 CSV text into non-blank records while preserving the physical
 * starting line number of each record (header is line 1).
 */
export function parseCsvRecords(text: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteClosed = false;
  let lineNo = 1;
  let startLine = 1;
  let index = 0;
  const length = text.length;

  const pushField = () => {
    cells.push(field);
    field = "";
  };

  const finalizeRecord = () => {
    pushField();
    const isBlank = cells.every((cell) => cell.trim() === "");
    if (!isBlank) {
      records.push({ row: startLine, cells });
    }
    cells = [];
    quoteClosed = false;
  };

  while (index < length) {
    const char = text[index];

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        quoteClosed = true;
        index += 1;
        continue;
      }
      if (char === "\r") {
        field += "\n";
        index += text[index + 1] === "\n" ? 2 : 1;
        lineNo += 1;
        continue;
      }
      if (char === "\n") {
        field += "\n";
        index += 1;
        lineNo += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }

    if (quoteClosed) {
      if (char === ",") {
        pushField();
        quoteClosed = false;
        index += 1;
        continue;
      }
      if (char === "\r") {
        index += text[index + 1] === "\n" ? 2 : 1;
        finalizeRecord();
        lineNo += 1;
        startLine = lineNo;
        continue;
      }
      if (char === "\n") {
        index += 1;
        finalizeRecord();
        lineNo += 1;
        startLine = lineNo;
        continue;
      }
      if (char === " " || char === "\t") {
        index += 1;
        continue;
      }
      throw invalidCsv("Unexpected character after a closing quote.");
    }

    if (char === '"') {
      if (field.length === 0) {
        inQuotes = true;
        index += 1;
        continue;
      }
      throw invalidCsv("Unexpected quote inside an unquoted field.");
    }
    if (char === ",") {
      pushField();
      index += 1;
      continue;
    }
    if (char === "\r") {
      index += text[index + 1] === "\n" ? 2 : 1;
      finalizeRecord();
      lineNo += 1;
      startLine = lineNo;
      continue;
    }
    if (char === "\n") {
      index += 1;
      finalizeRecord();
      lineNo += 1;
      startLine = lineNo;
      continue;
    }
    field += char;
    index += 1;
  }

  if (inQuotes) {
    throw invalidCsv("Unterminated quoted field.");
  }

  if (quoteClosed || field.length > 0 || cells.length > 0) {
    finalizeRecord();
  }

  return records;
}

interface ParsedHeader {
  headerCount: number;
  indexes: Map<string, number>;
}

function parseHeader(record: CsvRecord): ParsedHeader {
  const normalized = record.cells.map(normalizeHeader);

  if (normalized.every((header) => header === "")) {
    throw new RobotCsvError("EMPTY_CSV", "CSV file has no header row.", 400);
  }

  const indexes = new Map<string, number>();
  for (let i = 0; i < normalized.length; i += 1) {
    const header = normalized[i];
    if (!KNOWN_HEADERS.has(header)) {
      const label = record.cells[i].trim() || "(empty)";
      throw new RobotCsvError("INVALID_CSV_HEADERS", `Unknown CSV header: ${label}.`, 400);
    }
    if (indexes.has(header)) {
      throw new RobotCsvError("INVALID_CSV_HEADERS", `Duplicate CSV header: ${record.cells[i].trim()}.`, 400);
    }
    indexes.set(header, i);
  }

  for (const required of REQUIRED_HEADERS) {
    if (!indexes.has(required)) {
      const label = required === "robot name" ? "Robot Name" : "IP";
      throw new RobotCsvError("INVALID_CSV_HEADERS", `Missing required CSV header: ${label}.`, 400);
    }
  }

  return { headerCount: normalized.length, indexes };
}

function normalizeOptional(value: string | undefined): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed === FRONTEND_PLACEHOLDER ? "" : trimmed;
}

export class RobotCsvService {
  constructor(private readonly robotService: RobotService) {}

  getTemplate(): string {
    return `${UTF8_BOM}${serializeCsv(["Robot Name", "IP", "Port"], [])}`;
  }

  async importCsv(solutionId: string, content: Buffer): Promise<RobotCsvImportResult> {
    if (content.length > CSV_MAX_FILE_BYTES) {
      throw new RobotCsvError("CSV_FILE_TOO_LARGE", "CSV file exceeds the 1 MiB limit.", 400);
    }

    const existingRobots = await this.robotService.list(solutionId);

    let text: string;
    try {
      text = decodeUtf8(content);
    } catch {
      throw invalidCsv("CSV file is not valid UTF-8.");
    }
    if (text.startsWith(UTF8_BOM)) {
      text = text.slice(1);
    }

    const records = parseCsvRecords(text);
    if (records.length === 0) {
      throw new RobotCsvError("EMPTY_CSV", "CSV file has no header row.", 400);
    }

    const header = parseHeader(records[0]);
    const dataRecords = records.slice(1);
    if (dataRecords.length > CSV_MAX_DATA_ROWS) {
      throw new RobotCsvError(
        "CSV_TOO_MANY_ROWS",
        `CSV file exceeds the maximum of ${CSV_MAX_DATA_ROWS} data rows.`,
        400
      );
    }

    const knownAddresses = new Set<string>();
    for (const robot of existingRobots) {
      knownAddresses.add(`${robot.address}:${robot.port}`);
    }

    const imported: ImportedRobotRow[] = [];
    const skipped: SkippedRobotRow[] = [];

    for (const record of dataRecords) {
      const row = record.row;

      if (record.cells.length > header.headerCount) {
        skipped.push({
          row,
          code: "INVALID_COLUMN_COUNT",
          message: "Row has more fields than the header.",
        });
        continue;
      }

      const cells = record.cells.length < header.headerCount
        ? [...record.cells, ...new Array(header.headerCount - record.cells.length).fill("")]
        : record.cells;

      const valueOf = (name: string): string => {
        const columnIndex = header.indexes.get(name);
        if (columnIndex === undefined) return "";
        return cells[columnIndex] ?? "";
      };

      const name = valueOf("robot name").trim();
      if (!name || name.length > NAME_MAX_LENGTH) {
        skipped.push({
          row,
          code: "INVALID_NAME",
          message: `Robot Name must be non-empty and at most ${NAME_MAX_LENGTH} characters.`,
        });
        continue;
      }

      const host = valueOf("ip").trim();
      if (!host || host.includes(":") || host.length > HOST_MAX_LENGTH) {
        skipped.push({
          row,
          code: "INVALID_ADDRESS",
          message: "IP must contain a host without a port (IPv4 or mDNS).",
        });
        continue;
      }

      const portText = valueOf("port").trim();
      let port = 22;
      if (portText !== "") {
        if (!/^[0-9]+$/.test(portText)) {
          skipped.push({
            row,
            code: "INVALID_PORT",
            message: "Port must be an integer between 1 and 65535.",
          });
          continue;
        }
        port = Number(portText);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          skipped.push({
            row,
            code: "INVALID_PORT",
            message: "Port must be an integer between 1 and 65535.",
          });
          continue;
        }
      }

      const parsed = parseAddressInput(`${host}:${port}`);
      if (!parsed) {
        skipped.push({
          row,
          code: "INVALID_ADDRESS",
          message: "IP must contain a host without a port (IPv4 or mDNS).",
        });
        continue;
      }

      const addressKey = `${parsed.host}:${parsed.port}`;
      if (knownAddresses.has(addressKey)) {
        skipped.push({
          row,
          code: "DUPLICATE_ADDRESS",
          message: `A robot with address ${addressKey} already exists.`,
        });
        continue;
      }

      try {
        const robot = await this.robotService.create(solutionId, {
          address: addressKey,
          alias: name,
        });
        knownAddresses.add(addressKey);
        imported.push({ row, robot });
      } catch (err) {
        if (err instanceof RobotAddressExistsError || (err instanceof AppError && err.code === "ROBOT_ADDRESS_EXISTS")) {
          knownAddresses.add(addressKey);
          skipped.push({
            row,
            code: "DUPLICATE_ADDRESS",
            message: `A robot with address ${addressKey} already exists.`,
          });
          continue;
        }
        throw err;
      }
    }

    return {
      ok: true,
      totalRows: dataRecords.length,
      importedCount: imported.length,
      skippedCount: skipped.length,
      imported,
      skipped,
    };
  }

  async exportCsv(solutionId: string): Promise<string> {
    const robots = await this.robotService.getRobotInfoList(solutionId);

    const optionalColumns = OPTIONAL_COLUMNS.map((column) => ({
      header: column.header,
      values: robots.map((robot) => normalizeOptional(column.select(robot))),
    })).filter((column) => column.values.some((value) => value.length > 0));

    const headers = ["Robot Name", "IP", "Port", ...optionalColumns.map((column) => column.header)];
    const rows = robots.map((robot, index) => [
      robot.alias,
      robot.address,
      String(robot.port),
      ...optionalColumns.map((column) => column.values[index] ?? ""),
    ]);

    return `${UTF8_BOM}${serializeCsv(headers, rows)}`;
  }
}
