import { Observable } from 'rxjs';
import { RegionStatus } from '../enums/RegionStatus';
import { RegionStatusEvent } from '../events/RegionStatusEvent';
import { SimAccessFlags } from '../enums/SimAccessFlags';

export interface RegionStatusResult
{
    status: RegionStatus;
    access?: number;
}

export type RegionStatusQuery = (regionName: string) => Promise<RegionStatusResult>;

export interface RegionRestartResult
{
    regionName: string;
    /** When a check first saw the region down (offline or not found). */
    wentDownAt: Date;
    /** When a check first saw the region online again after that. */
    cameBackAt: Date;
}

/**
 * Turns a MapBlockReply entry into a status, the same way Firestorm's region tracker
 * (alfloaterregiontracker.cpp, via LLSimInfo::isDown) decides a region is down.
 */
export function classifyMapBlock(block: { X: number, Y: number, Access: number } | undefined): RegionStatusResult
{
    if (block === undefined)
    {
        return { status: RegionStatus.Unknown };
    }
    if (block.Access === SimAccessFlags.Down as number)
    {
        return { status: RegionStatus.Offline, access: block.Access };
    }
    if (block.Access === SimAccessFlags.NonExistent as number || (block.X === 0 && block.Y === 0))
    {
        return { status: RegionStatus.NotFound, access: block.Access };
    }
    return { status: RegionStatus.Online, access: block.Access };
}

export function isDown(status: RegionStatus): boolean
{
    return status === RegionStatus.Offline || status === RegionStatus.NotFound;
}

/**
 * Polls a region's status and emits a RegionStatusEvent for the first check and for every change.
 * The query is never run twice at once; the next check starts intervalMs after the previous one ends.
 */
export function watchRegionStatus(query: RegionStatusQuery, regionName: string, intervalMs: number): Observable<RegionStatusEvent>
{
    return new Observable<RegionStatusEvent>((subscriber) =>
    {
        let stopped = false;
        let timer: NodeJS.Timeout | undefined = undefined;
        let previous: RegionStatus | undefined = undefined;

        const check = async(): Promise<void> =>
        {
            let result: RegionStatusResult = { status: RegionStatus.Unknown };
            try
            {
                result = await query(regionName);
            }
            catch (_e: unknown)
            {
                // No answer: report Unknown
            }
            if (stopped)
            {
                return;
            }
            if (result.status !== previous)
            {
                const evt = new RegionStatusEvent();
                evt.regionName = regionName;
                evt.status = result.status;
                evt.previousStatus = previous;
                evt.access = result.access;
                evt.checkedAt = new Date();
                previous = result.status;
                subscriber.next(evt);
            }
            if (!stopped)
            {
                timer = setTimeout(() =>
                {
                    void check();
                }, intervalMs);
            }
        };
        void check();

        return (): void =>
        {
            stopped = true;
            if (timer !== undefined)
            {
                clearTimeout(timer);
            }
        };
    });
}

/**
 * Resolves once the region has been seen going down (offline or not found) and then coming back online.
 * Unknown results (no answer) are ignored, since they say nothing about the region itself.
 */
export async function waitForRegionRestart(query: RegionStatusQuery, regionName: string, intervalMs: number, timeoutMs: number): Promise<RegionRestartResult>
{
    return new Promise<RegionRestartResult>((resolve, reject) =>
    {
        let wentDownAt: Date | undefined = undefined;
        let timeout: NodeJS.Timeout | undefined = undefined;
        const subscription = watchRegionStatus(query, regionName, intervalMs).subscribe((evt) =>
        {
            if (isDown(evt.status))
            {
                wentDownAt ??= evt.checkedAt;
            }
            else if (evt.status === RegionStatus.Online && wentDownAt !== undefined)
            {
                clearTimeout(timeout);
                subscription.unsubscribe();
                resolve({ regionName, wentDownAt, cameBackAt: evt.checkedAt });
            }
        });
        timeout = setTimeout(() =>
        {
            subscription.unsubscribe();
            reject(new Error(wentDownAt === undefined
                ? `Region ${regionName} was not seen going down within ${timeoutMs} ms`
                : `Region ${regionName} went down but was not seen coming back within ${timeoutMs} ms`));
        }, timeoutMs);
    });
}
