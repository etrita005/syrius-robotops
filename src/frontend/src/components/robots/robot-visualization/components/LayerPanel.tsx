import { useMemo, useState } from "react";
import { Checkbox, TextInput } from "@carbon/react";
import { ChevronDown, ChevronUp } from "@carbon/icons-react";
import { LASER_SOURCES, LAYER_DEFINITIONS, selectedLaserTopic } from "../config/topics";
import type { LayerConfig, LayerDefinition } from "../types/visualization";

interface Props {
  configs: Record<string, LayerConfig>;
  onVisible: (id: string, visible: boolean) => void;
  onUpdate: (id: string, patch: Partial<LayerConfig>) => void;
  onMove?: (id: string, delta: -1 | 1) => void;
}

const GROUPS: Array<{ id: string; label: string; groups: LayerDefinition["group"][] }> = [
  { id: "map", label: "Maps & CSpace", groups: ["map"] },
  { id: "path", label: "Navigation Paths", groups: ["path"] },
  { id: "robot", label: "Robot & Sensing", groups: ["robot", "laser"] },
  { id: "markers", label: "Markers & Imagery", groups: ["marker", "shadow", "image"] },
];

/**
 * @brief Grouped layer tree with visibility, saved filter, and expandable
 *        per-layer presentation controls.
 * @param[in] configs Current layer configuration by id.
 * @param[in] onVisible Toggles a layer and therefore its topic subscriptions.
 * @param[in] onUpdate Updates color, opacity, point size, device, or capacity.
 * @param[in] onMove Reorders scene layers.
 * @note Global Map starts expanded so its opacity control remains immediately
 *       reachable on first load; other rows expand on demand.
 */
export function LayerPanel({ configs, onVisible, onUpdate, onMove }: Props) {
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(["global_map"]));

  const enabled = useMemo(
    () => LAYER_DEFINITIONS.filter((layer) => configs[layer.id]?.visible).length,
    [configs],
  );

  const toggleExpanded = (id: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const query = filter.trim().toLowerCase();

  return (
    <section className="panel layer-panel" aria-label="Layers">
      <header className="panel-header">
        <h2 className="panel-title">Layers</h2>
        <span className="panel-count">
          {enabled} of {LAYER_DEFINITIONS.length} enabled
        </span>
      </header>

      <TextInput
        id="layer-filter"
        labelText="Filter layers"
        placeholder="Filter layers"
        size="sm"
        hideLabel
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />

      <div className="layer-groups">
        {GROUPS.map((group) => {
          const layers = LAYER_DEFINITIONS.filter((layer) => group.groups.includes(layer.group));
          const matching = layers.filter(
            (layer) => !query || layer.label.toLowerCase().includes(query),
          );
          if (matching.length === 0) {
            return null;
          }
          const visible = layers.filter((layer) => configs[layer.id]?.visible).length;
          return (
            <div key={group.id} className="layer-group">
              <h3>
                <span>{group.label}</span>
                <span className="layer-group-count">
                  {visible}/{layers.length}
                </span>
              </h3>
              {matching.map((layer) => {
                const config = configs[layer.id];
                if (!config) {
                  return null;
                }
                const isExpanded = expanded.has(layer.id);
                return (
                  <div
                    key={layer.id}
                    className={`layer-row${config.visible ? " is-visible" : ""}`}
                  >
                    <div className="layer-row-main">
                      <span
                        className="layer-rail"
                        style={{ backgroundColor: config.color }}
                        aria-hidden="true"
                      />
                      <Checkbox
                        id={`layer-${layer.id}`}
                        labelText={layer.label}
                        checked={config.visible}
                        onChange={(_event, state) => onVisible(layer.id, state.checked)}
                      />
                      <button
                        type="button"
                        className="layer-expand"
                        aria-label={`${layer.label} settings`}
                        aria-expanded={isExpanded}
                        onClick={() => toggleExpanded(layer.id)}
                      >
                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>
                    </div>
                    {config.visible && isExpanded ? (
                      <div className="layer-controls">
                        {layer.id !== "map_markers" && layer.id !== "mapping_markers" && <label className="control control-color">
                          <span>Color</span>
                          <input
                            type="color"
                            aria-label={`${layer.label} color`}
                            value={config.color}
                            onChange={(event) =>
                              onUpdate(layer.id, { color: event.target.value })
                            }
                          />
                        </label>}
                        <label className="control control-opacity">
                          <span>Opacity</span>
                          <input
                            type="range"
                            aria-label={`${layer.label} opacity`}
                            min="0"
                            max="1"
                            step="0.05"
                            value={config.opacity}
                            onChange={(event) =>
                              onUpdate(layer.id, { opacity: Number(event.target.value) })
                            }
                          />
                          <output className="mono">{Math.round(config.opacity * 100)}%</output>
                        </label>
                        {layer.id === "laser" ? (
                          <div className="laser-controls">
                            <label className="control laser-source">
                              <span>Data source</span>
                              <select
                                aria-label="Laser data source"
                                value={selectedLaserTopic(config.laserSource)}
                                onChange={(event) => onUpdate(layer.id, { laserSource: event.target.value })}
                              >
                                {LASER_SOURCES.map(({ topic, label }) => (
                                  <option key={topic} value={topic}>{label}</option>
                                ))}
                              </select>
                            </label>
                            <label className="control control-number">
                              <span>Point size</span>
                              <input
                                type="range"
                                aria-label="Laser point size"
                                min="1"
                                max="8"
                                step="1"
                                value={config.pointSize}
                                onChange={(event) =>
                                  onUpdate(layer.id, {
                                    pointSize: Number(event.target.value),
                                  })
                                }
                              />
                            </label>
                            <label className="control control-number">
                              <span>Device</span>
                              <input
                                type="number"
                                aria-label="Laser device ID"
                                placeholder="All"
                                min="0"
                                value={config.deviceId ?? ""}
                                onChange={(event) =>
                                  onUpdate(layer.id, {
                                    deviceId:
                                      event.target.value === ""
                                        ? undefined
                                        : Number(event.target.value),
                                  })
                                }
                              />
                            </label>
                            <label className="control control-number">
                              <span>Max points</span>
                              <input
                                type="number"
                                aria-label="Laser max points"
                                min="100"
                                max="200000"
                                step="1000"
                                value={config.maxPoints}
                                onChange={(event) =>
                                  onUpdate(layer.id, {
                                    maxPoints: Number(event.target.value),
                                  })
                                }
                              />
                            </label>
                          </div>
                        ) : null}
                        {onMove && layer.scene ? (
                          <div className="order-controls">
                            <span>Order</span>
                            <button
                              type="button"
                              aria-label={`${layer.label} move up`}
                              onClick={() => onMove(layer.id, -1)}
                            >
                              <ChevronUp size={14} />
                            </button>
                            <button
                              type="button"
                              aria-label={`${layer.label} move down`}
                              onClick={() => onMove(layer.id, 1)}
                            >
                              <ChevronDown size={14} />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })}
        {query &&
        !LAYER_DEFINITIONS.some((layer) => layer.label.toLowerCase().includes(query)) ? (
          <p className="empty-state">No layers match “{filter}”.</p>
        ) : null}
      </div>
    </section>
  );
}
