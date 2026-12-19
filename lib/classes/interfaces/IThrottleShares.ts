/**
 * How the bandwidth asked of a sim (AgentThrottle) is split between its seven channels,
 * as shares of the total. They needn't add up to 1: they are scaled so they do.
 */
export interface IThrottleShares
{
    /** Resends of reliable packets not acknowledged. */
    resend: number;
    /** Terrain patches (LayerData). */
    land: number;
    /** The wind layer (LayerData). */
    wind: number;
    /** The cloud layer (LayerData). */
    cloud: number;
    /** Object updates: prims, attachments, avatars' terse updates. */
    task: number;
    /** Textures over UDP (ImageData / ImagePacket). */
    texture: number;
    /** Assets over UDP (transfers). */
    asset: number;
}

/** The split used when none is given (as before). */
export const DEFAULT_THROTTLE_SHARES: Readonly<IThrottleShares> = {
    resend: 0.1,
    land: 0.172,
    wind: 0.05,
    cloud: 0.05,
    task: 0.234,
    texture: 0.234,
    asset: 0.16
};
