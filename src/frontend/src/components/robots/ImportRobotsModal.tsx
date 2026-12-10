import React, { useCallback, useRef, useState } from "react";
import {
  Button,
  ComposedModal,
  InlineLoading,
  InlineNotification,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@carbon/react";
import type { RobotCsvImportResult } from "../../api/robotApi.js";

const MAX_FILE_BYTES = 1024 * 1024;

interface ImportRobotsModalProps {
  onClose: () => void;
  onImport: (file: File) => Promise<RobotCsvImportResult>;
  onDownloadTemplate: () => Promise<void>;
}

type ImportStatus = "select" | "importing" | "result" | "error";

function validateFile(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".csv")) {
    return "Only .csv files are supported.";
  }
  if (file.size === 0) {
    return "The selected file is empty.";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "CSV file exceeds the 1 MiB limit.";
  }
  return null;
}

export default function ImportRobotsModal({
  onClose,
  onImport,
  onDownloadTemplate,
}: ImportRobotsModalProps) {
  const [status, setStatus] = useState<ImportStatus>("select");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<RobotCsvImportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const textSecondary = "#525252";

  const resetToSelect = useCallback(() => {
    setStatus("select");
    setFile(null);
    setResult(null);
    setErrorMessage("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const handleClose = useCallback(() => {
    if (status === "importing") return;
    resetToSelect();
    onClose();
  }, [onClose, resetToSelect, status]);

  const handleFileSelected = useCallback((selected: File) => {
    const message = validateFile(selected);
    setFile(selected);
    setResult(null);
    if (message) {
      setErrorMessage(message);
      setStatus("error");
      return;
    }
    setErrorMessage("");
    setStatus("select");
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      setDragOver(false);
      const dropped = event.dataTransfer.files[0];
      if (dropped) handleFileSelected(dropped);
    },
    [handleFileSelected]
  );

  const handleImport = useCallback(async () => {
    if (!file || submittingRef.current) return;
    const message = validateFile(file);
    if (message) {
      setErrorMessage(message);
      setStatus("error");
      return;
    }
    submittingRef.current = true;
    setStatus("importing");
    setErrorMessage("");
    try {
      const importResult = await onImport(file);
      setResult(importResult);
      setStatus("result");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Import failed.");
      setStatus("error");
    } finally {
      submittingRef.current = false;
    }
  }, [file, onImport]);

  const renderFileInfo = () => {
    if (!file) return null;
    return (
      <div
        style={{
          padding: "0.75rem 1rem",
          backgroundColor: "#f0f8ff",
          border: "1px solid #0f62fe",
          borderRadius: "4px",
          marginTop: "1rem",
        }}
      >
        <p style={{ fontWeight: 600 }}>{file.name}</p>
        <p style={{ color: textSecondary, fontSize: "0.75rem" }}>
          {(file.size / 1024).toFixed(1)} KiB
        </p>
      </div>
    );
  };

  const renderSelect = () => (
    <>
      <p style={{ color: textSecondary, marginBottom: "0.25rem" }}>
        Upload a CSV file to add robots to this solution.
      </p>
      <p style={{ color: textSecondary, marginBottom: "0.25rem" }}>
        Required: Robot Name, IP. Optional: Port (defaults to 22).
      </p>
      <p style={{ color: textSecondary, marginBottom: "1rem" }}>
        IP supports the existing IPv4 and mDNS address formats.
      </p>
      <Button kind="tertiary" size="sm" onClick={() => void onDownloadTemplate()}>
        Download Template
      </Button>
      <div
        style={{
          border: `2px dashed ${dragOver ? "#0f62fe" : "#8d8d8d"}`,
          borderRadius: "8px",
          padding: "2.5rem 2rem",
          textAlign: "center",
          backgroundColor: dragOver ? "#f0f8ff" : "#f4f4f4",
          transition: "border-color 0.2s ease, background-color 0.2s ease",
          marginTop: "1rem",
        }}
        onDrop={handleDrop}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
      >
        <Button kind="tertiary" onClick={() => fileInputRef.current?.click()}>
          {file ? "Change file" : "Browse files"}
        </Button>
        <p style={{ color: "#8d8d8d", marginTop: "1rem", fontSize: "0.875rem" }}>
          or drag and drop a .csv file here
        </p>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        style={{ display: "none" }}
        onChange={(event) => {
          const selected = event.target.files?.[0];
          event.target.value = "";
          if (selected) handleFileSelected(selected);
        }}
      />
      {renderFileInfo()}
      <p style={{ color: "#8d8d8d", marginTop: "1rem", fontSize: "0.75rem" }}>
        Example: AGV-01,192.168.1.101,22
      </p>
    </>
  );

  const renderImporting = () => (
    <div style={{ textAlign: "center", padding: "2rem" }}>
      <InlineLoading description="Importing robots..." status="active" />
      <p style={{ color: textSecondary, marginTop: "1rem" }}>
        The robots will appear in the list when the import completes.
      </p>
    </div>
  );

  const renderResult = () => {
    if (!result) return null;
    const warning = result.skippedCount > 0;
    return (
      <>
        <InlineNotification
          kind={warning ? "warning" : "success"}
          title="Import completed"
          subtitle={`${result.importedCount} imported, ${result.skippedCount} skipped`}
          lowContrast
          hideCloseButton
        />
        {warning && (
          <div
            style={{
              maxHeight: "16rem",
              overflowY: "auto",
              border: "1px solid #e0e0e0",
              marginTop: "1rem",
            }}
          >
            <Table size="sm">
              <TableHead>
                <TableRow>
                  <TableHeader>Row</TableHeader>
                  <TableHeader>Reason</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {result.skipped.map((item) => (
                  <TableRow key={`${item.row}-${item.code}`}>
                    <TableCell>{item.row}</TableCell>
                    <TableCell>{item.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {result.importedCount > 0 && (
          <p style={{ color: textSecondary, marginTop: "1rem" }}>
            Valid rows were added. Existing robots were not changed.
          </p>
        )}
      </>
    );
  };

  const renderError = () => (
    <InlineNotification
      kind="error"
      title="Import failed"
      subtitle={errorMessage}
      lowContrast
      hideCloseButton
    />
  );

  const footer = () => {
    if (status === "result") {
      return (
        <>
          <Button kind="secondary" onClick={resetToSelect}>
            Import another
          </Button>
          <Button kind="primary" onClick={handleClose}>
            Close
          </Button>
        </>
      );
    }
    if (status === "error") {
      return (
        <>
          <Button kind="secondary" onClick={resetToSelect}>
            Try again
          </Button>
          <Button kind="primary" onClick={handleClose}>
            Close
          </Button>
        </>
      );
    }
    return (
      <>
        <Button kind="secondary" onClick={handleClose} disabled={status === "importing"}>
          Cancel
        </Button>
        <Button
          kind="primary"
          onClick={() => void handleImport()}
          disabled={!file || status === "importing"}
        >
          Import
        </Button>
      </>
    );
  };

  return (
    <ComposedModal open size="md" onClose={handleClose}>
      <ModalHeader title="Import Robots" />
      <ModalBody>
        {status === "select" && renderSelect()}
        {status === "importing" && renderImporting()}
        {status === "result" && renderResult()}
        {status === "error" && renderError()}
      </ModalBody>
      <ModalFooter>{footer()}</ModalFooter>
    </ComposedModal>
  );
}
