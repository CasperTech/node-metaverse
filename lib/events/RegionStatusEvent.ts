import type { RegionStatus } from '../enums/RegionStatus';

export class RegionStatusEvent
{
    public regionName: string;
    public status: RegionStatus;
    /** The status reported by the previous check, if any. */
    public previousStatus?: RegionStatus;
    /** Raw Access byte from MapBlockReply, when the grid answered. */
    public access?: number;
    public checkedAt: Date;
}
