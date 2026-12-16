export interface RobotProfile {
  id: string;
  name: string;
  url: string;
}

export interface StoredSettings {
  theme: "white" | "g100";
  activeProfileId: string | null;
  profiles: RobotProfile[];
  layers: Record<string, unknown>;
}
