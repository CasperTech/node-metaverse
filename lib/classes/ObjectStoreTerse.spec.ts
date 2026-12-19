import * as assert from 'assert';
import { vi } from 'vitest';
import { ObjectStoreLite } from './ObjectStoreLite';
import { ObjectStoreFull } from './ObjectStoreFull';
import { ClientEvents } from './ClientEvents';
import { ImprovedTerseObjectUpdateMessage } from './messages/ImprovedTerseObjectUpdate';
import { GameObject } from './public/GameObject';
import { Avatar } from './public/Avatar';
import { UUID } from './UUID';
import { Vector3 } from './Vector3';
import { Quaternion } from './Quaternion';
import { Utils } from './Utils';
import { BotOptionFlags } from '../enums/BotOptionFlags';
import { PCode } from '../enums/PCode';
import type { Packet } from './Packet';
import type { Circuit } from './Circuit';
import type { Agent } from './Agent';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment */

interface Harness
{
    store: ObjectStoreLite;
    events: ClientEvents;
    deliver: (msg: ImprovedTerseObjectUpdateMessage) => void;
    requested: number[];
    agents: Map<string, Avatar>;
}

function makeStore(StoreClass: typeof ObjectStoreLite, options: BotOptionFlags): Harness
{
    let handler: ((packet: Packet) => void) | undefined = undefined;
    const circuit = {
        sessionID: UUID.random(),
        subscribeToMessages: (_ids: number[], cb: (packet: Packet) => void) =>
        {
            handler = cb;
            return { unsubscribe: (): void => { /* nothing */ } };
        },
        sendMessage: (): number => 0
    } as unknown as Circuit;
    const agents = new Map<string, Avatar>();
    const agent = {
        localID: 0,
        agentID: UUID.random(),
        currentRegion: { agents }
    } as unknown as Agent;
    const events = new ClientEvents();
    const store = new StoreClass(circuit, agent, events, options);
    const requested: number[] = [];
    vi.spyOn(store as any, 'requestMissingObject').mockImplementation(async(localID: unknown) =>
    {
        requested.push(localID as number);
        return Promise.resolve();
    });
    return {
        store,
        events,
        requested,
        agents,
        deliver: (msg): void =>
        {
            handler?.({ message: msg } as unknown as Packet);
        }
    };
}

function addObject(h: Harness, localID: number, pcode: PCode, parentID = 0): GameObject
{
    const o = new GameObject();
    o.ID = localID;
    o.FullID = UUID.random();
    o.PCode = pcode;
    o.ParentID = parentID;
    o.Position = new Vector3([1, 1, 1]);
    o.Rotation = Quaternion.getIdentity();
    o.Scale = new Vector3([1, 1, 1]);
    o.region = { objects: h.store } as any;
    (h.store as any).objects.set(localID, o);
    return o;
}

/** One ImprovedTerseObjectUpdate ObjectData.Data block. */
function terseBlock(localID: number, position: [number, number, number], avatar: boolean): Buffer
{
    const parts: Buffer[] = [];
    const head = Buffer.alloc(6);
    head.writeUInt32LE(localID, 0);
    head.writeUInt8(0, 4); // State
    head.writeUInt8(avatar ? 1 : 0, 5);
    parts.push(head);
    if (avatar)
    {
        parts.push(Buffer.alloc(16)); // CollisionPlane
    }
    const pos = Buffer.alloc(12);
    pos.writeFloatLE(position[0], 0);
    pos.writeFloatLE(position[1], 4);
    pos.writeFloatLE(position[2], 8);
    parts.push(pos);
    const u16 = (values: number[], lower: number, upper: number): Buffer =>
    {
        const b = Buffer.alloc(values.length * 2);
        values.forEach((v, i) => b.writeUInt16LE(Utils.FloatToUInt16(v, lower, upper), i * 2));
        return b;
    };
    parts.push(u16([0.5, 0, 0], -128, 128)); // Velocity
    parts.push(u16([0, 0, 0], -64, 64)); // Acceleration
    parts.push(u16([0, 0, 0, 1], -1, 1)); // Rotation
    parts.push(u16([0, 0, 0], -64, 64)); // AngularVelocity
    return Buffer.concat(parts);
}

function terseMessage(blocks: Buffer[], dilation = 0.5): ImprovedTerseObjectUpdateMessage
{
    const msg = new ImprovedTerseObjectUpdateMessage();
    msg.RegionData = { RegionHandle: 0 as any, TimeDilation: Math.round(dilation * 65535) };
    msg.ObjectData = blocks.map((Data) => ({ Data, TextureEntry: Buffer.alloc(0) }));
    return msg;
}

describe('Terse object updates', () =>
{
    const stores: ObjectStoreLite[] = [];
    function harness(StoreClass: typeof ObjectStoreLite, options: BotOptionFlags): Harness
    {
        const h = makeStore(StoreClass, options);
        stores.push(h.store);
        return h;
    }
    afterEach(() =>
    {
        for (const s of stores.splice(0))
        {
            s.shutdown();
        }
    });

    function run(h: Harness, localID: number, avatar = false): { updated: number[], dilation: number[] }
    {
        const updated: number[] = [];
        const dilation: number[] = [];
        h.events.onObjectUpdatedTerseEvent.subscribe((e) => updated.push(e.localID));
        h.events.onRegionTimeDilation.subscribe((d) => dilation.push(d));
        h.deliver(terseMessage([terseBlock(localID, [10, 20, 30], avatar)]));
        return { updated, dilation };
    }

    it('lite store: ignored by default, but time dilation is still reported', () =>
    {
        const h = harness(ObjectStoreLite, BotOptionFlags.LiteObjectStore);
        const o = addObject(h, 5, PCode.Prim);
        const { updated, dilation } = run(h, 5);
        assert.deepStrictEqual(updated, []);
        assert.strictEqual(dilation.length, 1);
        assert.ok(Math.abs(dilation[0] - 0.5) < 0.001);
        assert.deepStrictEqual(o.Position?.toArray(), [1, 1, 1]);
        assert.deepStrictEqual(h.requested, []);
    });

    it('lite store + TerseUpdates: decodes and emits', () =>
    {
        const h = harness(ObjectStoreLite, BotOptionFlags.LiteObjectStore | BotOptionFlags.TerseUpdates);
        const o = addObject(h, 5, PCode.Prim);
        const { updated } = run(h, 5);
        assert.deepStrictEqual(updated, [5]);
        assert.deepStrictEqual(o.Position?.toArray(), [10, 20, 30]);
        assert.ok(o.Velocity !== undefined && Math.abs(o.Velocity.x - 0.5) < 0.01);
    });

    it('lite store + TerseUpdates: asks for an unknown object', () =>
    {
        const h = harness(ObjectStoreLite, BotOptionFlags.LiteObjectStore | BotOptionFlags.TerseUpdates);
        const { updated } = run(h, 99);
        assert.deepStrictEqual(updated, []);
        assert.deepStrictEqual(h.requested, [99]);
    });

    it('StoreMyAttachmentsOnly + TerseUpdates: updates avatars, does not ask for unknown objects', () =>
    {
        const h = harness(ObjectStoreLite, BotOptionFlags.LiteObjectStore | BotOptionFlags.StoreMyAttachmentsOnly | BotOptionFlags.TerseUpdates);
        const av = addObject(h, 7, PCode.Avatar);
        const avatar = Avatar.fromGameObject(av);
        h.agents.set(av.FullID.toString(), avatar);
        const updated: number[] = [];
        h.events.onObjectUpdatedTerseEvent.subscribe((e) => updated.push(e.localID));
        h.deliver(terseMessage([terseBlock(7, [50, 60, 70], true), terseBlock(123, [1, 2, 3], false)]));
        assert.deepStrictEqual(updated, [7]);
        assert.deepStrictEqual(avatar.position.toArray(), [50, 60, 70]);
        assert.deepStrictEqual(h.requested, []);
    });

    it('StoreMyAttachmentsOnly without TerseUpdates: ignored', () =>
    {
        const h = harness(ObjectStoreLite, BotOptionFlags.LiteObjectStore | BotOptionFlags.StoreMyAttachmentsOnly);
        addObject(h, 7, PCode.Avatar);
        const { updated, dilation } = run(h, 7, true);
        assert.deepStrictEqual(updated, []);
        assert.strictEqual(dilation.length, 1);
    });

    it('full store: applied by default and keeps the rtree current', () =>
    {
        const h = harness(ObjectStoreFull, BotOptionFlags.None);
        const o = addObject(h, 5, PCode.Prim);
        const { updated } = run(h, 5);
        assert.deepStrictEqual(updated, [5]);
        assert.deepStrictEqual(o.Position?.toArray(), [10, 20, 30]);
        const found = (h.store as ObjectStoreFull).rtree?.search({ minX: 9, minY: 19, minZ: 29, maxX: 11, maxY: 21, maxZ: 31 });
        assert.strictEqual(found?.length, 1);
    });

    it('full store + NoTerseUpdates: ignored, time dilation still reported', () =>
    {
        const h = harness(ObjectStoreFull, BotOptionFlags.NoTerseUpdates);
        const o = addObject(h, 5, PCode.Prim);
        const { updated, dilation } = run(h, 5);
        assert.deepStrictEqual(updated, []);
        assert.strictEqual(dilation.length, 1);
        assert.deepStrictEqual(o.Position?.toArray(), [1, 1, 1]);
    });

    it('full store + StoreMyAttachmentsOnly: still ignored by default, as before', () =>
    {
        const h = harness(ObjectStoreFull, BotOptionFlags.StoreMyAttachmentsOnly);
        addObject(h, 5, PCode.Prim);
        const { updated } = run(h, 5);
        assert.deepStrictEqual(updated, []);
    });

    it('NoTerseUpdates wins over TerseUpdates', () =>
    {
        const h = harness(ObjectStoreLite, BotOptionFlags.LiteObjectStore | BotOptionFlags.TerseUpdates | BotOptionFlags.NoTerseUpdates);
        addObject(h, 5, PCode.Prim);
        const { updated } = run(h, 5);
        assert.deepStrictEqual(updated, []);
    });
});

describe('Seated avatar positions', () =>
{
    function objects(list: GameObject[]): { getObjectByLocalID: (id: number) => GameObject, getObjectsByParent: () => GameObject[] }
    {
        const byID = new Map(list.map((o) => [o.ID, o]));
        return {
            getObjectsByParent: (): GameObject[] => [],
            getObjectByLocalID: (id: number): GameObject =>
            {
                const o = byID.get(id);
                if (!o)
                {
                    throw new Error('No object found');
                }
                return o;
            }
        };
    }

    function object(id: number, parentID: number, position: number[], rotation: Quaternion, pcode = PCode.Prim): GameObject
    {
        const o = new GameObject();
        o.ID = id;
        o.FullID = UUID.random();
        o.ParentID = parentID;
        o.PCode = pcode;
        o.Position = new Vector3(position);
        o.Rotation = rotation;
        return o;
    }

    const close = (a: number[], b: number[]): boolean => a.every((v, i) => Math.abs(v - b[i]) < 1e-4);
    const turn90 = Quaternion.fromAxis(new Vector3([0, 0, 1]), Math.PI / 2);

    it('standing: the object position is the region position', () =>
    {
        const av = object(1, 0, [100, 50, 20], Quaternion.getIdentity(), PCode.Avatar);
        av.region = { objects: objects([av]) } as any;
        const g = Avatar.regionGeometry(av);
        assert.ok(g && close(g.position.toArray(), [100, 50, 20]));
    });

    it('seated on a root prim: offset rotated by the seat and added to it', () =>
    {
        const seat = object(2, 0, [100, 100, 20], turn90);
        const av = object(1, 2, [1, 0, 0.5], Quaternion.getIdentity(), PCode.Avatar);
        av.region = { objects: objects([seat, av]) } as any;
        const g = Avatar.regionGeometry(av);
        assert.ok(g, 'resolved');
        // A 90 degree turn about z maps +x to +y.
        assert.ok(close(g.position.toArray(), [100, 101, 20.5]), g.position.toArray().join(','));
        assert.ok(close(new Vector3([1, 0, 0]).multiplyQuaternion(g.rotation).toArray(), [0, 1, 0]));
    });

    it('seated on a child prim: walks up to the root', () =>
    {
        const root = object(3, 0, [100, 100, 20], turn90);
        const child = object(2, 3, [2, 0, 0], Quaternion.getIdentity());
        const av = object(1, 2, [1, 0, 0], Quaternion.getIdentity(), PCode.Avatar);
        av.region = { objects: objects([root, child, av]) } as any;
        const g = Avatar.regionGeometry(av);
        assert.ok(g && close(g.position.toArray(), [100, 103, 20]), g?.position.toArray().join(','));
    });

    it('seated on an unknown prim: unresolved, so the avatar keeps its coarse position', () =>
    {
        const av = object(1, 2, [1, 0, 0.5], Quaternion.getIdentity(), PCode.Avatar);
        av.region = { objects: objects([av]) } as any;
        assert.strictEqual(Avatar.regionGeometry(av), undefined);

        const avatar = new Avatar(UUID.random(), 'Seated', 'Resident');
        avatar.coarsePosition = new Vector3([128, 128, 22]);
        avatar.processObjectUpdate(av);
        assert.deepStrictEqual(avatar.position.toArray(), [128, 128, 22]);
        let moved = 0;
        avatar.onMoved.subscribe(() => moved++);
        avatar.coarsePosition = new Vector3([129, 128, 22]);
        assert.strictEqual(moved, 1);
        assert.deepStrictEqual(avatar.position.toArray(), [129, 128, 22]);
    });
});
