import { describe, expect, it } from 'vitest';
import { parseAlertExtraParams, parseRegionRestartAlert } from './RegionRestart';
import { LLSD } from './llsd/LLSD';
import { LLSDMap } from './llsd/LLSDMap';
import { LLSDInteger } from './llsd/LLSDInteger';

function info(id: string, extra: string | Buffer): { Message: Buffer, ExtraParams: Buffer }
{
    return {
        Message: Buffer.from(id + '\0', 'utf-8'),
        ExtraParams: typeof extra === 'string' ? Buffer.from(extra + '\0', 'utf-8') : extra
    };
}

describe('parseRegionRestartAlert', () =>
{
    it('parses RegionRestartMinutes with notation params', () =>
    {
        const res = parseRegionRestartAlert('', [info('RegionRestartMinutes', "{'MINUTES':i5,'NAME':'Ahern'}")]);
        expect(res).toEqual({ cancelled: false, secondsRemaining: 300, regionName: 'Ahern', source: 'notification' });
    });

    it('parses RegionRestartSeconds with XML params', () =>
    {
        const xml = LLSD.toXML(new LLSDMap({ SECONDS: new LLSDInteger(30), NAME: 'Morris' }));
        const res = parseRegionRestartAlert('', [info('RegionRestartSeconds', xml)]);
        expect(res).toEqual({ cancelled: false, secondsRemaining: 30, regionName: 'Morris', source: 'notification' });
    });

    it('parses binary params', () =>
    {
        const bin = Buffer.concat([Buffer.from('<? llsd/binary ?>\n'), LLSD.toBinary(new LLSDMap({ SECONDS: new LLSDInteger(15), NAME: 'Bin' }))]);
        const res = parseRegionRestartAlert('', [info('RegionRestartSeconds', bin)]);
        expect(res?.secondsRemaining).toBe(15);
        expect(res?.regionName).toBe('Bin');
    });

    it('recognises the cancel text', () =>
    {
        expect(parseRegionRestartAlert('/Region restart cancelled.', [])).toEqual({ cancelled: true, secondsRemaining: 0, source: 'legacy' });
    });

    it('recognises legacy RESTART_X text', () =>
    {
        expect(parseRegionRestartAlert('/RESTART_X_MINUTES 2', [])?.secondsRemaining).toBe(120);
        expect(parseRegionRestartAlert('/RESTART_X_SECONDS 45', undefined)?.secondsRemaining).toBe(45);
    });

    it('ignores unrelated alerts', () =>
    {
        expect(parseRegionRestartAlert('Home position set.', [info('HomePositionSet', '')])).toBeUndefined();
        expect(parseRegionRestartAlert('/Some other system message', [])).toBeUndefined();
    });

    it('tolerates broken params', () =>
    {
        expect(parseAlertExtraParams(Buffer.from('{not llsd'))).toBeUndefined();
        expect(parseRegionRestartAlert('', [info('RegionRestartMinutes', '{garbage')])?.secondsRemaining).toBe(0);
    });
});
