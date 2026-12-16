import type { DecoderId } from "../../types/visualization";
import { decodeGridMap, type GridDecodeOptions } from "./gridMap";
import { decodeLaserCartesian, decodeLaserPolar } from "./laser";
import { decodeMapAndPath } from "./mapPreview";
import { decodeMarker, decodeMapMarkerPoses } from "./marker";
import { decodePath } from "./path";
import { decodePose } from "./pose";
import { decodeRobotInfo, decodeRobotShape, decodeShadowCollection } from "./robot";
import { decodeImu, decodeOdom, decodeSonar } from "./sensors";

export function decodeByKind(
  decoder: DecoderId,
  value: unknown,
  gridOptions: GridDecodeOptions = {},
): unknown {
  switch (decoder) {
    case "pose":
      return decodePose(value);
    case "gridMap":
      return decodeGridMap(value, Date.now(), gridOptions);
    case "laserCartesian":
      return decodeLaserCartesian(value);
    case "laserPolar":
      return decodeLaserPolar(value);
    case "pathRoute":
      return decodePath(value, "route");
    case "pathHybrid":
      return decodePath(value, "hybrid_a_star");
    case "pathGlobal":
      return decodePath(value, "global");
    case "pathDwa":
      return decodePath(value, "dwa");
    case "robotShape":
      return decodeRobotShape(value);
    case "robotInfo":
      return decodeRobotInfo(value);
    case "shadowCollection":
      return decodeShadowCollection(value);
    case "mapPreviewLocal":
    case "mapPreviewGlobal":
      return decodeMapAndPath(value);
    case "marker":
      return decodeMarker(value);
    case "markerPoses":
      return decodeMapMarkerPoses(value);
    case "imu":
      return decodeImu(value);
    case "odom":
      return decodeOdom(value);
    case "sonar":
      return decodeSonar(value);
  }
}
