export class RegionRestartEvent
{
    /** Name of the region that is restarting, as sent by the simulator (or the current region for legacy text alerts). */
    public regionName: string;

    /** True when the simulator announced "Region restart cancelled." */
    public cancelled: boolean;

    /** Seconds until the restart, as announced. 0 when cancelled. */
    public secondsRemaining: number;

    /** Estimated wall-clock time of the restart. Undefined when cancelled. */
    public restartAt?: Date;

    /** Which mechanism carried the notice: the named "RegionRestartMinutes/Seconds" notification, or a legacy "/RESTART_X_..." or "/Region restart cancelled." text alert. */
    public source: 'notification' | 'legacy';

    /** The raw AlertData.Message text. */
    public message: string;
}
