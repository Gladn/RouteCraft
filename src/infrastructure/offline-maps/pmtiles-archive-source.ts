import { PMTiles, Protocol, type RangeResponse, type Source } from "pmtiles";
import type { MapArchiveSource } from "@/application/ports/offline-map.port";
import { OpfsMapArchiveStorage, opfsMapArchiveStorage } from "./opfs-map-archive.storage";

let protocol: Protocol | null = null;
let protocolRegistered = false;

function metadataVectorLayerIds(metadata: unknown): string[] {
  const vectorLayers = (metadata as { vector_layers?: unknown })?.vector_layers;
  return Array.isArray(vectorLayers)
    ? vectorLayers.flatMap((layer: unknown) => typeof (layer as { id?: unknown })?.id === "string" ? [(layer as { id: string }).id] : [])
    : [];
}

export function ensurePmTilesProtocol(register: (name: string, handler: Protocol["tile"]) => void): Protocol {
  protocol ??= new Protocol();
  if (!protocolRegistered) {
    register("pmtiles", protocol.tile);
    protocolRegistered = true;
  }
  return protocol;
}

export class OpfsPmTilesSource implements Source {
  constructor(
    private readonly storage: OpfsMapArchiveStorage,
    private readonly fileName: string,
    private readonly key: string,
  ) {}
  getKey(): string { return this.key; }
  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
    signal?.throwIfAborted();
    const file = await this.storage.getFile(this.fileName);
    const data = await file.slice(offset, offset + length).arrayBuffer();
    signal?.throwIfAborted();
    return { data, etag: `${file.size}:${file.lastModified}` };
  }
}

export class RemotePmTilesSource implements MapArchiveSource {
  private validation: Promise<void> | null = null;
  private vectorLayerIds: Promise<string[]> | null = null;
  private readonly archive: PMTiles;
  constructor(private readonly url: string) { this.archive = new PMTiles(url); }
  getKey(): string { return this.url; }
  async getProtocolUrl(): Promise<string> { return `pmtiles://${this.url}`; }
  async getVectorLayerIds(): Promise<string[]> {
    this.vectorLayerIds ??= this.archive.getMetadata().then(metadataVectorLayerIds).catch((error: unknown) => {
      this.vectorLayerIds = null;
      throw error;
    });
    return this.vectorLayerIds;
  }
  async validate(): Promise<void> {
    this.validation ??= this.archive.getHeader().then(() => undefined).catch((error: unknown) => {
      this.validation = null;
      throw error;
    });
    await this.validation;
  }
}

export class LocalOpfsPmTilesSource implements MapArchiveSource {
  private vectorLayerIds: Promise<string[]> | null = null;
  constructor(private readonly fileName: string, private readonly regionId: string) {}
  getKey(): string { return `opfs://routecraft/maps/${this.fileName}?region=${this.regionId}`; }
  async getProtocolUrl(): Promise<string> {
    if (!protocol) throw new Error("PMTiles protocol не зарегистрирован.");
    const source = new OpfsPmTilesSource(opfsMapArchiveStorage, this.fileName, this.getKey());
    protocol.add(new PMTiles(source));
    return `pmtiles://${source.getKey()}`;
  }
  async validate(): Promise<void> {
    const source = new OpfsPmTilesSource(opfsMapArchiveStorage, this.fileName, this.getKey());
    const archive = new PMTiles(source);
    await archive.getHeader();
    await archive.getMetadata();
  }
  async getVectorLayerIds(): Promise<string[]> {
    this.vectorLayerIds ??= (async () => {
      const source = new OpfsPmTilesSource(opfsMapArchiveStorage, this.fileName, this.getKey());
      const metadata = await new PMTiles(source).getMetadata();
      return metadataVectorLayerIds(metadata);
    })().catch((error: unknown) => {
      this.vectorLayerIds = null;
      throw error;
    });
    return this.vectorLayerIds;
  }
}

export class OfflineFirstMapArchiveSource {
  private readonly remoteSources = new Map<string, RemotePmTilesSource>();
  constructor(private readonly remoteFallbackUrl: string) {}
  async resolve(options: { localFileName?: string; regionId?: string; remoteUrl?: string; online: boolean }): Promise<MapArchiveSource | null> {
    if (options.localFileName && options.regionId) return new LocalOpfsPmTilesSource(options.localFileName, options.regionId);
    if (!options.online) return null;
    const url = options.remoteUrl || this.remoteFallbackUrl;
    const cached = this.remoteSources.get(url);
    if (cached) return cached;
    const source = new RemotePmTilesSource(url);
    this.remoteSources.set(url, source);
    return source;
  }
}

export const defaultMapArchiveSource = new OfflineFirstMapArchiveSource(
  process.env.NEXT_PUBLIC_BASEMAP_PMTILES_URL ?? "/maps/global/v4.pmtiles",
);
