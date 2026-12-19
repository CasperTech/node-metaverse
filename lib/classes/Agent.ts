import { UUID } from './UUID';
import { RightsFlags } from '../enums/RightsFlags';
import { Vector3 } from './Vector3';
import { Inventory } from './Inventory';
import type { Wearable } from './Wearable';
import type { Region } from './Region';
import { Message } from '../enums/Message';
import type { Packet } from './Packet';
import type { AvatarAnimationMessage } from './messages/AvatarAnimation';
import { AgentUpdateMessage } from './messages/AgentUpdate';
import { Quaternion } from './Quaternion';
import { AgentState } from '../enums/AgentState';
import { BuiltInAnimations } from '../enums/BuiltInAnimations';
import { AgentWearablesRequestMessage } from './messages/AgentWearablesRequest';
import type { AgentWearablesUpdateMessage } from './messages/AgentWearablesUpdate';
import { RezMultipleAttachmentsFromInvMessage } from './messages/RezMultipleAttachmentsFromInv';
import { InventoryType } from '../enums/InventoryType';
import { AttachmentPoint } from '../enums/AttachmentPoint';
import { Utils } from './Utils';
import type { ClientEvents } from './ClientEvents';
import type * as Long from 'long';
import type { GroupChatSessionAgentListEvent } from '../events/GroupChatSessionAgentListEvent';
import { AgentFlags } from '../enums/AgentFlags';
import { ControlFlags } from '../enums/ControlFlags';
import { PacketFlags } from '../enums/PacketFlags';
import { FolderType } from '../enums/FolderType';
import type { Subscription } from 'rxjs';
import { Subject } from 'rxjs';
import { InventoryFolder } from './InventoryFolder';
import { BulkUpdateInventoryEvent } from '../events/BulkUpdateInventoryEvent';
import type { BulkUpdateInventoryMessage } from './messages/BulkUpdateInventory';
import { InventoryItem } from './InventoryItem';
import type { AgentDataUpdateMessage } from './messages/AgentDataUpdate';
import { InventoryLibrary } from '../enums/InventoryLibrary';
import { AssetType } from '../enums/AssetType';

export class Agent
{
    public firstName: string;
    public lastName: string;
    public localID = 0;
    public agentID: UUID;
    public activeGroupID: UUID = UUID.zero();
    public accessMax: string;
    public regionAccess: string;
    public agentAccess: string;
    public currentRegion: Region;

    public openID: {
        'token'?: string,
        'url'?: string
    } = {};
    public AOTransition: boolean;
    public buddyList: {
        'buddyRightsGiven': RightsFlags,
        'buddyID': UUID,
        'buddyRightsHas': RightsFlags
    }[] = [];
    public uiFlags: {
        'allowFirstLife'?: boolean
    } = {};
    public maxGroups: number;
    public agentFlags: number;
    public startLocation: string;
    public cofVersion: number;
    public home: {
        'regionHandle'?: Long,
        'position'?: Vector3,
        'lookAt'?: Vector3
    } = {};
    public snapshotConfigURL: string;
    public readonly inventory: Inventory;
    public gestures: {
        assetID: UUID,
        itemID: UUID
    }[] = [];
    public estateManager = false;
    public appearanceComplete = false;
    public agentAppearanceService: string;
    public onGroupChatExpired = new Subject<UUID>();
    public cameraLookAt: Vector3 = new Vector3([0.979546, 0.105575, -0.171303]);
    public cameraCenter: Vector3 = new Vector3([199.58, 203.95, 24.304]);
    public cameraLeftAxis: Vector3 = new Vector3([-1.0, 0.0, 0]);
    public cameraUpAxis: Vector3 = new Vector3([0.0, 0.0, 1.0]);
    public cameraFar = 1;
    public readonly appearanceCompleteEvent: Subject<void> = new Subject<void>();

    private readonly headRotation = Quaternion.getIdentity();
    private readonly bodyRotation = Quaternion.getIdentity();

    private wearables?: {
        attachments: Wearable[];
        serialNumber: number
    };
    private agentUpdateTimer: NodeJS.Timeout | null = null;

    private controlFlags: ControlFlags = 0;

    private readonly clientEvents: ClientEvents;
    private animSubscription?: Subscription;
    private readonly chatSessions = new Map<string, {
        agents: Map<string, {
            hasVoice: boolean;
            isModerator: boolean
        }>,
        timeout?: NodeJS.Timeout
    }>();


    public constructor(clientEvents: ClientEvents)
    {
        this.inventory = new Inventory(this);
        this.clientEvents = clientEvents;
        this.clientEvents.onGroupChatAgentListUpdate.subscribe((event: GroupChatSessionAgentListEvent) =>
        {
            const str = event.groupID.toString();

            const agent = event.agentID.toString();

            const session = this.chatSessions.get(str);
            if (session === undefined)
            {
                return;
            }

            if (event.entered)
            {
                if (session.agents === undefined)
                {
                    session.agents = new Map<string, {
                        hasVoice: boolean;
                        isModerator: boolean
                    }>();
                }
                session.agents.set(agent, {
                    hasVoice: event.canVoiceChat,
                    isModerator: event.isModerator
                });
            }
            else
            {
                session.agents.delete(agent);
            }
        });
    }

    public updateLastMessage(groupID: UUID): void
    {
        const str = groupID.toString();
        const entry = this.chatSessions.get(str);
        if (entry === undefined)
        {
            return;
        }
        if (entry.timeout !== undefined)
        {
            clearInterval(entry.timeout);
            entry.timeout = setTimeout(this.groupChatExpired.bind(this, groupID), 900000);
        }
    }

    public setIsEstateManager(is: boolean): void
    {
        this.estateManager = is;
    }

    public getSessionAgentCount(uuid: UUID): number
    {
        const str = uuid.toString();
        const session = this.chatSessions.get(str);
        if (session === undefined)
        {
            return 0;
        }
        else
        {
            return session.agents.size;
        }
    }

    public addChatSession(uuid: UUID, timeout: boolean): boolean
    {
        const str = uuid.toString();
        if (this.chatSessions.has(str))
        {
            return false;
        }
        this.chatSessions.set(str, {
            agents: new Map<string, {
                hasVoice: boolean,
                isModerator: boolean
            }>(),
            timeout: timeout ? setTimeout(this.groupChatExpired.bind(this, uuid), 900000) : undefined
        });
        return true;
    }

    public groupChatExpired(groupID: UUID): void
    {
        this.onGroupChatExpired.next(groupID);
    }

    public hasChatSession(uuid: UUID): boolean
    {
        const str = uuid.toString();
        return this.chatSessions.has(str);
    }

    public deleteChatSession(uuid: UUID): boolean
    {
        const str = uuid.toString();
        if (!this.chatSessions.has(str))
        {
            return false;
        }
        this.chatSessions.delete(str);
        return true;
    }

    public setCurrentRegion(region: Region): void
    {
        if (this.animSubscription !== undefined)
        {
            this.animSubscription.unsubscribe();
        }
        this.currentRegion = region;
        this.animSubscription = this.currentRegion.circuit.subscribeToMessages([
            Message.AvatarAnimation,
            Message.AgentDataUpdate,
            Message.BulkUpdateInventory
        ], this.onMessage.bind(this));
    }

    public circuitActive(): void
    {
        this.agentUpdateTimer = setInterval(this.sendAgentUpdate.bind(this), 1000);
    }

    public shutdown(): void
    {
        if (this.agentUpdateTimer !== null)
        {
            clearInterval(this.agentUpdateTimer);
            this.agentUpdateTimer = null;
        }
    }

    public async setInitialAppearance(): Promise<void>
    {
        const circuit = this.currentRegion.circuit;
        const wearablesRequest: AgentWearablesRequestMessage = new AgentWearablesRequestMessage();
        wearablesRequest.AgentData = {
            AgentID: this.agentID,
            SessionID: circuit.sessionID
        };
        circuit.sendMessage(wearablesRequest, PacketFlags.Reliable);

        const wearables: AgentWearablesUpdateMessage = await circuit.waitForMessage<AgentWearablesUpdateMessage>(Message.AgentWearablesUpdate, 30000);

        if (!this.wearables || wearables.AgentData.SerialNum > this.wearables.serialNumber)
        {
            this.wearables = {
                serialNumber: wearables.AgentData.SerialNum,
                attachments: []
            };
            for (const wearable of wearables.WearableData)
            {
                if (this.wearables.attachments)
                {
                    this.wearables.attachments.push({
                        itemID: wearable.ItemID,
                        assetID: wearable.AssetID,
                        wearableType: wearable.WearableType
                    });
                }
            }
        }


        // Wear the Current Outfit Folder's attachments the simulator didn't restore, in the
        // background: the avatar's attachments are still arriving at this point.
        this.completeOutfit().catch((e: unknown) =>
        {
            console.error('Unable to complete the outfit');
            console.error(e);
        });
        this.appearanceComplete = true;
        this.appearanceCompleteEvent.next();
    }

    public setControlFlag(flag: ControlFlags): void
    {
        this.controlFlags = this.controlFlags | flag;
    }

    public clearControlFlag(flag: ControlFlags): void
    {
        this.controlFlags = this.controlFlags & ~flag;
    }

    /**
     * Wear the Current Outfit Folder's attachments that aren't attached yet, as the
     * viewer does at login (LLAppearanceMgr / LLAgentWearables::userAttachMultipleAttachments).
     *
     * The folder holds links: an attachment's link points (assetID) at the object's
     * inventory item, which is what a worn object's AttachItemID names. The simulator
     * restores some attachments by itself, and they arrive after login, so this waits
     * until the avatar's attachments have stopped changing for a few seconds before
     * comparing. The missing ones are added at their own attachment points
     * (AttachmentPt 0x80 | 0: add, the item's last point) one at a time, as the
     * viewer's LLAttachmentsMgr does (max_objects_per_request = 1 per idle loop, each
     * request its own RezMultipleAttachmentsFromInv with its own CompoundMsgID; its
     * comment: requesting many attachments at once causes frequent server-side
     * failures). Names and descriptions are cut to the inventory's limits so a packet
     * stays small (the circuit doesn't split packets).
     */
    public async completeOutfit(): Promise<void>
    {
        const region = this.currentRegion;
        const circuit = region.circuit;
        const sleep = async(ms: number): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, ms));
        const stillHere = (): boolean => this.currentRegion === region && this.currentRegion.circuit === circuit;

        // Our avatar's local ID arrives with its first object update.
        for (let i = 0; i < 60 && this.localID === 0; i++)
        {
            await sleep(1000);
        }
        if (this.localID === 0 || !stillHere())
        {
            return;
        }

        const wornItems = (): Set<string> =>
        {
            const ids = new Set<string>();
            for (const obj of region.objects.getObjectsByParent(this.localID))
            {
                if (obj.hasNameValueEntry('AttachItemID'))
                {
                    ids.add(obj.getNameValueEntry('AttachItemID').toLowerCase());
                }
            }
            return ids;
        };

        // Settle: the same attachments for 5 s in a row, or 30 s at most.
        let last = -1;
        let stable = 0;
        for (let i = 0; i < 30 && stable < 5; i++)
        {
            await sleep(1000);
            const n = wornItems().size;
            stable = n === last ? stable + 1 : 0;
            last = n;
        }
        if (!stillHere())
        {
            return;
        }

        const outfit = await this.getWearables();
        const worn = wornItems();
        const missing: { itemID: UUID, item: InventoryItem }[] = [];
        for (const item of outfit.items)
        {
            let target: string | undefined = undefined;
            if (item.type === AssetType.Link && (item.inventoryType === InventoryType.Object || item.inventoryType === InventoryType.Attachment))
            {
                target = item.assetID.toString();
            }
            else if (item.type === AssetType.Object)
            {
                target = item.itemID.toString();
            }
            if (target === undefined || worn.has(target.toLowerCase()) || missing.some((m) => m.itemID.toString() === target))
            {
                continue;
            }
            missing.push({ itemID: new UUID(target), item });
        }
        if (missing.length === 0)
        {
            console.log('Outfit complete: nothing to attach');
            return;
        }
        console.log('Completing the outfit: attaching ' + missing.length + ' item(s): ' + missing.map((m) => m.item.name).join(', '));

        // Inventory names are at most 63 bytes and descriptions 127; cut at a character boundary.
        const field = (text: string, maxBytes: number): Buffer =>
        {
            let t = text;
            while (Buffer.byteLength(t, 'utf8') > maxBytes)
            {
                t = t.slice(0, -1);
            }
            return Utils.StringToBuffer(t);
        };
        for (const one of missing)
        {
            if (!stillHere())
            {
                return;
            }
            const msg = new RezMultipleAttachmentsFromInvMessage();
            msg.AgentData = {
                AgentID: this.agentID,
                SessionID: circuit.sessionID
            };
            msg.HeaderData = {
                CompoundMsgID: UUID.random(),
                TotalObjects: 1,
                FirstDetachAll: false
            };
            msg.ObjectData = [one].map(({ itemID, item }) => ({
                ItemID: itemID,
                OwnerID: this.agentID,
                AttachmentPt: 0x80 | AttachmentPoint.Default,
                ItemFlags: item.flags,
                GroupMask: item.permissions.groupMask,
                EveryoneMask: item.permissions.everyoneMask,
                NextOwnerMask: item.permissions.nextOwnerMask,
                Name: field(item.name, 63),
                Description: field(item.description, 127)
            }));
            circuit.sendMessage(msg, PacketFlags.Reliable);
            await sleep(100);
        }
    }

    public async getWearables(): Promise<InventoryFolder>
    {
        for (const uuid of this.inventory.main.skeleton.keys())
        {
            const folder = this.inventory.main.skeleton.get(uuid);
            if (folder && folder.typeDefault === FolderType.CurrentOutfit)
            {
                await folder.populate(false);
                return folder;
            }
        }
        throw new Error('Unable to get wearables from inventory')
    }

    public sendAgentUpdate(): void
    {
        if (!this.currentRegion)
        {
            return;
        }
        const circuit = this.currentRegion.circuit;
        const agentUpdate: AgentUpdateMessage = new AgentUpdateMessage();
        agentUpdate.AgentData = {
            AgentID: this.agentID,
            SessionID: circuit.sessionID,
            HeadRotation: this.headRotation,
            BodyRotation: this.bodyRotation,
            State: AgentState.None,
            CameraCenter: this.cameraCenter,
            CameraAtAxis: this.cameraLookAt,
            CameraLeftAxis: this.cameraLeftAxis,
            CameraUpAxis: this.cameraUpAxis,
            Far: this.cameraFar,
            ControlFlags: this.controlFlags,
            Flags: AgentFlags.None
        };
        circuit.sendMessage(agentUpdate, 0 as PacketFlags);
    }

    private onMessage(packet: Packet): void
    {
        if (packet.message.id === Message.AgentDataUpdate)
        {
            const msg = packet.message as AgentDataUpdateMessage;
            this.activeGroupID = msg.AgentData.ActiveGroupID;
        }
        else if (packet.message.id === Message.BulkUpdateInventory)
        {
            const msg = packet.message as BulkUpdateInventoryMessage;
            const evt = new BulkUpdateInventoryEvent();

            for (const newItem of msg.ItemData)
            {
                const folder = this.inventory.findFolder(newItem.FolderID);
                const item = new InventoryItem(folder ?? undefined, this);
                item.assetID = newItem.AssetID;
                item.inventoryType = newItem.InvType;
                item.name = Utils.BufferToStringSimple(newItem.Name);
                item.salePrice = newItem.SalePrice;
                item.saleType = newItem.SaleType;
                item.created = new Date(newItem.CreationDate * 1000);
                item.parentID = newItem.FolderID;
                item.flags = newItem.Flags;
                item.itemID = newItem.ItemID;
                item.description = Utils.BufferToStringSimple(newItem.Description);
                item.type = newItem.Type;
                item.callbackID = newItem.CallbackID;
                item.permissions.baseMask = newItem.BaseMask;
                item.permissions.groupMask = newItem.GroupMask;
                item.permissions.nextOwnerMask = newItem.NextOwnerMask;
                item.permissions.ownerMask = newItem.OwnerMask;
                item.permissions.everyoneMask = newItem.EveryoneMask;
                item.permissions.owner = newItem.OwnerID;
                item.permissions.creator = newItem.CreatorID;
                item.permissions.group = newItem.GroupID;
                item.permissions.groupOwned = newItem.GroupOwned;
                evt.itemData.push(item);
            }
            for (const newFolder of msg.FolderData)
            {
                const fld = new InventoryFolder(InventoryLibrary.Main, this.inventory.main, this);
                fld.typeDefault = newFolder.Type;
                fld.name = Utils.BufferToStringSimple(newFolder.Name);
                fld.folderID = newFolder.FolderID;
                fld.parentID = newFolder.ParentID;
                evt.folderData.push(fld);
            }
            this.clientEvents.onBulkUpdateInventoryEvent.next(evt);
        }
        else if (packet.message.id === Message.AvatarAnimation)
        {
            const animMsg = packet.message as AvatarAnimationMessage;
            if (animMsg.Sender.ID.toString() === this.agentID.toString())
            {
                for (const anim of animMsg.AnimationList)
                {
                    const a = anim.AnimID.toString() as BuiltInAnimations;
                    if (a === BuiltInAnimations.STANDUP ||
                        a === BuiltInAnimations.PRE_JUMP ||
                        a === BuiltInAnimations.LAND ||
                        a === BuiltInAnimations.MEDIUM_LAND ||
                        a === BuiltInAnimations.WALK ||
                        a === BuiltInAnimations.RUN)
                    {
                        // TODO: Pretty sure this isn't the best way to do this
                        this.controlFlags = ControlFlags.AGENT_CONTROL_FINISH_ANIM;
                        this.sendAgentUpdate();
                        this.controlFlags = 0;
                    }
                }
            }
        }
    }
}
