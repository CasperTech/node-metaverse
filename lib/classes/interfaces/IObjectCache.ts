import type { UUID } from '../UUID';

/**
 * One cached object: the compressed update block (ObjectUpdateCompressed
 * ObjectData.Data) the sim sent for it, with its update flags and CRC, and the
 * last GLTF material override message for it (LLSD notation), if any.
 */
export interface ObjectCacheEntry
{
    crc: number;
    updateFlags: number;
    data: Buffer;
    materialOverrides?: string;
}

/**
 * The cached objects of one region, held in memory while the bot is in it.
 * Calls are synchronous: implementations load the region's data in
 * IObjectCache.openRegion().
 */
export interface IObjectCacheRegion
{
    /** Number of cached objects (0 tells the sim the cache is empty: it then sends full updates instead of cache probes). */
    readonly size: number;

    /**
     * The entry for a cache probe (ObjectUpdateCached): the entry if its CRC
     * matches, 'changed' if cached with another CRC, undefined if not cached.
     */
    lookup: (localID: number, crc: number) => ObjectCacheEntry | 'changed' | undefined;

    /** A compressed full update arrived: store it (replacing any older one, keeping its material overrides). */
    store: (localID: number, entry: ObjectCacheEntry) => void;

    /** A material override message arrived for an object (LLSD notation, as received). */
    storeMaterialOverrides: (localID: number, notation: string) => void;

    /** The sim killed the object: forget it. */
    remove: (localID: number) => void;
}

/**
 * An object cache, like the viewer's VOCache: set Bot.objectCache to one and the
 * bot answers the sim's cache probes from it, asking only for objects that are
 * missing or changed.
 */
export interface IObjectCache
{
    /**
     * Called at each region handshake, before the reply: the region's cached
     * objects (empty if none, or if the region's cache ID changed), or undefined
     * to not cache this region.
     */
    openRegion: (regionID: UUID, cacheID: UUID, regionName: string) => Promise<IObjectCacheRegion | undefined>;
}
