import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyMapBlock, waitForRegionRestart, watchRegionStatus } from './RegionStatusWatcher';
import type { RegionStatusResult } from './RegionStatusWatcher';
import { RegionStatus } from '../enums/RegionStatus';
import type { RegionStatusEvent } from '../events/RegionStatusEvent';

function sequence(statuses: (RegionStatus | Error)[]): () => Promise<RegionStatusResult>
{
    let i = 0;
    return async(): Promise<RegionStatusResult> =>
    {
        const s = statuses[Math.min(i++, statuses.length - 1)];
        if (s instanceof Error)
        {
            throw s;
        }
        return Promise.resolve({ status: s });
    };
}

describe('classifyMapBlock', () =>
{
    it('maps access codes like Firestorm', () =>
    {
        expect(classifyMapBlock({ X: 1000, Y: 1000, Access: 13 }).status).toBe(RegionStatus.Online);
        expect(classifyMapBlock({ X: 1000, Y: 1000, Access: 254 }).status).toBe(RegionStatus.Offline);
        expect(classifyMapBlock({ X: 0, Y: 0, Access: 255 }).status).toBe(RegionStatus.NotFound);
        expect(classifyMapBlock({ X: 0, Y: 0, Access: 21 }).status).toBe(RegionStatus.NotFound);
        expect(classifyMapBlock(undefined).status).toBe(RegionStatus.Unknown);
    });
});

describe('watchRegionStatus', () =>
{
    beforeEach(() =>
    {
        vi.useFakeTimers();
    });
    afterEach(() =>
    {
        vi.useRealTimers();
    });

    it('emits the first status and only changes after that', async() =>
    {
        const query = sequence([RegionStatus.Online, RegionStatus.Online, RegionStatus.Offline, new Error('boom'), RegionStatus.Online]);
        const seen: RegionStatusEvent[] = [];
        const sub = watchRegionStatus(query, 'Ahern', 1000).subscribe((e) => seen.push(e));
        await vi.advanceTimersByTimeAsync(4500);
        sub.unsubscribe();
        expect(seen.map((e) => e.status)).toEqual([RegionStatus.Online, RegionStatus.Offline, RegionStatus.Unknown, RegionStatus.Online]);
        expect(seen[1].previousStatus).toBe(RegionStatus.Online);
        expect(seen[0].regionName).toBe('Ahern');
    });

    it('stops polling on unsubscribe', async() =>
    {
        const query = vi.fn(sequence([RegionStatus.Online]));
        const sub = watchRegionStatus(query, 'Ahern', 1000).subscribe(() => { /* nothing */ });
        await vi.advanceTimersByTimeAsync(2500);
        sub.unsubscribe();
        const calls = query.mock.calls.length;
        await vi.advanceTimersByTimeAsync(5000);
        expect(query.mock.calls.length).toBe(calls);
    });
});

describe('waitForRegionRestart', () =>
{
    beforeEach(() =>
    {
        vi.useFakeTimers();
    });
    afterEach(() =>
    {
        vi.useRealTimers();
    });

    it('resolves after down then back online, ignoring unknown', async() =>
    {
        const query = sequence([RegionStatus.Online, RegionStatus.Unknown, RegionStatus.Offline, RegionStatus.NotFound, RegionStatus.Unknown, RegionStatus.Online]);
        const p = waitForRegionRestart(query, 'Ahern', 1000, 60000);
        await vi.advanceTimersByTimeAsync(6000);
        const res = await p;
        expect(res.regionName).toBe('Ahern');
        expect(res.cameBackAt.getTime()).toBeGreaterThan(res.wentDownAt.getTime());
    });

    it('times out if the region never goes down', async() =>
    {
        const p = waitForRegionRestart(sequence([RegionStatus.Online]), 'Ahern', 1000, 5000);
        const check = expect(p).rejects.toThrow('was not seen going down');
        await vi.advanceTimersByTimeAsync(6000);
        await check;
    });

    it('times out if the region never comes back', async() =>
    {
        const p = waitForRegionRestart(sequence([RegionStatus.Online, RegionStatus.Offline]), 'Ahern', 1000, 5000);
        const check = expect(p).rejects.toThrow('was not seen coming back');
        await vi.advanceTimersByTimeAsync(6000);
        await check;
    });
});
