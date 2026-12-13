export enum RegionProtocolFlags
{
    None  = 0,
    AgentAppearanceService = 1,
    /** The viewer's object cache for the region is empty: no need to send cache probes. */
    ObjectCacheEmpty = 2,
    SelfAppearanceSupport = 4
}
