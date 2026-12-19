export enum RegionStatus
{
    /** The grid reports the region as up. */
    Online = 'online',
    /** The grid reports the region with access code SIM_ACCESS_DOWN (254), which is what Firestorm's region tracker shows in red. */
    Offline = 'offline',
    /** The grid says no such region exists right now (access 255, or no grid position). Seen briefly while a region restarts. */
    NotFound = 'not_found',
    /** No answer came back, for example a timeout or a dead circuit. */
    Unknown = 'unknown'
}
