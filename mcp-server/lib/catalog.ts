import catalogJson from "@/data/dbt-catalog.json";

export type CatalogTest = {
  name: string;
  type: "generic" | "singular";
  column: string | null;
  severity: string;
  details?: Record<string, unknown>;
};

export type CatalogMart = {
  unique_id: string;
  name: string;
  dataset: string;
  description: string;
  materialized: string;
  partition_by: unknown;
  cluster_by: string[] | null;
  columns: { name: string; description: string }[];
  tests: CatalogTest[];
};

export type GraphNode = {
  name: string;
  resource_type: "model" | "source";
  layer: string;
  materialized: string | null;
  description: string;
  depends_on: string[];
};

type Catalog = {
  dbt_project: string;
  marts: CatalogMart[];
  graph: Record<string, GraphNode>;
};

export const catalog = catalogJson as Catalog;

export function findMart(name: string): CatalogMart | undefined {
  return catalog.marts.find((m) => m.name === name);
}

export function martNames(): string[] {
  return catalog.marts.map((m) => m.name);
}

export type LineageResult = {
  model: string;
  upstream: { name: string; resource_type: string; layer: string; depth: number; description: string }[];
  edges: { from: string; to: string }[];
};

/** Walks the dependency graph upstream from a model (breadth-first). */
export function upstreamLineage(modelName: string, maxDepth = 10): LineageResult | undefined {
  const entry = Object.entries(catalog.graph).find(([, n]) => n.resource_type === "model" && n.name === modelName);
  if (!entry) return undefined;

  const [startId] = entry;
  const seen = new Map<string, number>();
  const edges: { from: string; to: string }[] = [];
  let frontier = [startId];

  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const parent of catalog.graph[id]?.depends_on ?? []) {
        edges.push({ from: catalog.graph[parent]?.name ?? parent, to: catalog.graph[id].name });
        if (!seen.has(parent)) {
          seen.set(parent, depth);
          next.push(parent);
        }
      }
    }
    frontier = next;
  }

  const upstream = [...seen.entries()]
    .map(([id, depth]) => {
      const n = catalog.graph[id];
      return { name: n?.name ?? id, resource_type: n?.resource_type ?? "unknown", layer: n?.layer ?? "unknown", depth, description: n?.description ?? "" };
    })
    .sort((a, b) => a.depth - b.depth || a.name.localeCompare(b.name));

  return { model: modelName, upstream, edges };
}
