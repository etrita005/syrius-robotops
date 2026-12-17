import { describe, expect, it } from "vitest";
import { decodeEnvelope, parseMediaFrame } from "../../src/components/robots/robot-visualization/protocol/envelope";

function makeFrame(header: Record<string, unknown>, payload: number[] = [1, 2, 3]): ArrayBuffer {
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const buffer = new ArrayBuffer(12 + headerBytes.length + payload.length);
  const bytes = new Uint8Array(buffer);
  bytes.set([73, 83, 66, 49]);
  const view = new DataView(buffer);
  view.setUint32(4, headerBytes.length, true);
  view.setUint32(8, payload.length, true);
  bytes.set(headerBytes, 12);
  bytes.set(payload, 12 + headerBytes.length);
  return buffer;
}

const header = {
  topic: "sensors_camera_image",
  codec: "jpeg",
  width: 2,
  height: 1,
  stride: 2,
  timestamp: 12.5,
  data_size: 3,
  id: { instance_id: 4, device_id: 5 },
};

describe("[TC-MEDIA-003] ISB1 media frame parsing", () => {
  it("parses header, payload and device identity", () => {
    const frame = parseMediaFrame(makeFrame(header), 100);
    expect(frame.header).toMatchObject({
      topic: "sensors_camera_image",
      codec: "jpeg",
      width: 2,
      height: 1,
      stride: 2,
      timestamp: 12.5,
      dataSize: 3,
    });
    expect(frame.header.id?.instanceId).toBe(4);
    expect(Array.from(frame.payload)).toEqual([1, 2, 3]);
    expect(frame.receivedAt).toBe(100);
  });

  it("rejects bad magic, truncated frames and data_size mismatch", () => {
    const badMagic = new Uint8Array(makeFrame(header));
    badMagic[0] = 0;
    expect(() => parseMediaFrame(badMagic.buffer)).toThrow(/magic/);
    expect(() => parseMediaFrame(new ArrayBuffer(4))).toThrow(/short/);
    expect(() =>
      parseMediaFrame(makeFrame({ ...header, data_size: 99 })),
    ).toThrow(/data_size/);
  });

  it("rejects invalid dimensions and missing topic", () => {
    expect(() => parseMediaFrame(makeFrame({ ...header, width: 0 }))).toThrow();
    expect(() => parseMediaFrame(makeFrame({ ...header, topic: "" }))).toThrow();
  });

  it("[TC-MEDIA-002] rejects depth16 stride smaller than 2 * width", () => {
    expect(() =>
      parseMediaFrame(
        makeFrame({
          ...header,
          topic: "sensors_depth_image",
          codec: "raw",
          pixel_format: "depth16",
          width: 4,
          height: 1,
          stride: 4,
          data_size: 3,
        }),
      ),
    ).toThrow(/depth stride/);
  });

  it("[TC-PROTO-001] decodes JSON envelopes and ignores non-object values", () => {
    expect(decodeEnvelope({ op: "publish", topic: "slam_pose", msg: { x: 1 } })).toEqual({
      op: "publish",
      topic: "slam_pose",
      msg: { x: 1 },
    });
    expect(decodeEnvelope(null)).toBeNull();
    expect(decodeEnvelope({ topic: "no-op" })).toBeNull();
  });
});
