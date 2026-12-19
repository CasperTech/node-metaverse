import { LLSD } from './llsd/LLSD';
import type { LLSDType } from './llsd/LLSDType';
import { LLSDMap } from './llsd/LLSDMap';
import { Utils } from './Utils';

export interface AlertInfoBlock
{
    Message: Buffer;
    ExtraParams: Buffer;
}

export interface RegionRestartNotice
{
    cancelled: boolean;
    secondsRemaining: number;
    regionName?: string;
    source: 'notification' | 'legacy';
}

const RESTART_CANCELLED = 'Region restart cancelled.';

/**
 * Parses the ExtraParams of an AlertInfo block. The viewer uses LLSDSerialize::deserialize,
 * which accepts XML, binary or notation, so we detect the format the same way.
 */
export function parseAlertExtraParams(raw: Buffer): LLSDType | undefined
{
    const head = raw.subarray(0, Math.min(raw.length, 32)).toString('utf-8').toLowerCase();
    try
    {
        const binaryHeader = /^<\?\s*llsd\/binary\s*\?>\n?/.exec(head);
        if (binaryHeader)
        {
            return LLSD.parseBinary(raw.subarray(binaryHeader[0].length));
        }
        let end = raw.length;
        while (end > 0 && raw[end - 1] === 0)
        {
            end--;
        }
        const buf = raw.subarray(0, end);
        if (buf.length === 0)
        {
            return undefined;
        }
        const text = buf.toString('utf-8').trim();
        if (text.startsWith('<?xml') || text.startsWith('<llsd'))
        {
            return LLSD.parseXML(text);
        }
        return LLSD.parseNotation(text);
    }
    catch (_e: unknown)
    {
        return undefined;
    }
}

function getField(params: LLSDType | undefined, key: string): LLSDType | undefined
{
    if (params instanceof LLSDMap)
    {
        return params.___data.get(key);
    }
    return undefined;
}

function toNumber(value: LLSDType | undefined): number | undefined
{
    if (value === undefined || value === null)
    {
        return undefined;
    }
    const n = typeof value === 'string' ? parseInt(value, 10) : Number(value.valueOf());
    return Number.isFinite(n) ? n : undefined;
}

/**
 * Recognises a region restart notice the same way the official viewer does
 * (llviewermessage.cpp: attempt_standard_notification and process_alert_core), plus
 * the legacy "/RESTART_X_MINUTES n" text that Firestorm handles for OpenSim grids.
 *
 * Returns undefined when the alert is not about a restart.
 */
export function parseRegionRestartAlert(alertText: string, alertInfo: AlertInfoBlock[] | undefined): RegionRestartNotice | undefined
{
    // 1. Named notification in an AlertInfo block (what Second Life sends today).
    for (const info of alertInfo ?? [])
    {
        const id = Utils.BufferToStringSimple(info.Message);
        if (id !== 'RegionRestartMinutes' && id !== 'RegionRestartSeconds')
        {
            continue;
        }
        const params = parseAlertExtraParams(info.ExtraParams);
        const amount = toNumber(getField(params, id === 'RegionRestartMinutes' ? 'MINUTES' : 'SECONDS')) ?? 0;
        const name = getField(params, 'NAME');
        return {
            cancelled: false,
            secondsRemaining: id === 'RegionRestartMinutes' ? amount * 60 : amount,
            regionName: typeof name === 'string' ? name : undefined,
            source: 'notification'
        };
    }

    // 2. System text alerts start with '/'.
    if (!alertText.startsWith('/'))
    {
        return undefined;
    }
    const text = alertText.substring(1);
    if (text.startsWith(RESTART_CANCELLED))
    {
        return { cancelled: true, secondsRemaining: 0, source: 'legacy' };
    }
    const match = /^RESTART_X_(MINUTES|SECONDS)\s*(\d+)/.exec(text);
    if (match)
    {
        const amount = parseInt(match[2], 10);
        return {
            cancelled: false,
            secondsRemaining: match[1] === 'MINUTES' ? amount * 60 : amount,
            source: 'legacy'
        };
    }
    return undefined;
}
