import { AvatarQueryResult } from './AvatarQueryResult';
import { GameObject } from './GameObject';
import { Vector3 } from '../Vector3';
import { Quaternion } from '../Quaternion';
import type { Subscription } from 'rxjs';
import { Subject } from 'rxjs';
import { UUID } from '../UUID';
import { BotOptionFlags } from '../../enums/BotOptionFlags';

export class Avatar extends AvatarQueryResult
{
    public onMoved: Subject<Avatar> = new Subject<Avatar>();
    public onTitleChanged: Subject<Avatar> = new Subject<Avatar>();
    public onLeftRegion: Subject<Avatar> = new Subject<Avatar>();
    public onAttachmentAdded: Subject<GameObject> = new Subject<GameObject>();
    public onAttachmentRemoved: Subject<GameObject> = new Subject<GameObject>();
    public onVisibleChanged: Subject<Avatar> = new Subject<Avatar>();

    private rotation: Quaternion = Quaternion.getIdentity();
    private title = '';

    private _isVisible = false;
    private _gameObject?: GameObject;
    private _position: Vector3 = Vector3.getZero();
    private _coarsePosition: Vector3 = Vector3.getZero();
    /**
     * Sitting on an object we don't have (always the case with StoreMyAttachmentsOnly): the
     * avatar's object position is relative to that object, so the coarse position is used.
     */
    private _seatUnresolved = false;

    private readonly attachments = new Map<string, GameObject>();


    public constructor(gameObjectOrID: GameObject | UUID, firstName: string, lastName: string)
    {
        super((gameObjectOrID instanceof UUID) ? gameObjectOrID : gameObjectOrID.FullID, firstName, lastName);

        if (gameObjectOrID instanceof GameObject)
        {
            this.gameObject = gameObjectOrID;
        }
    }

    public static fromGameObject(obj: GameObject): Avatar
    {
        let firstName = 'Unknown';
        let lastName = 'Avatar';

        const fnValue = obj.NameValue.get('FirstName');
        if (fnValue !== undefined)
        {
            firstName = fnValue.value;
        }
        const lnValue = obj.NameValue.get('LastName');
        if (lnValue !== undefined)
        {
            lastName = lnValue.value;
        }

        const av = new Avatar(obj, firstName , lastName);
        const titleValue = obj.NameValue.get('Title');
        if (titleValue !== undefined)
        {
            av.setTitle(titleValue.value);
        }
        av.processObjectUpdate(obj);
        return av;
    }

    /**
     * The avatar's position and rotation in the region. A seated avatar's object position and
     * rotation are relative to the prim it sits on, and a child prim's to its root, so they're
     * combined up the parent chain. Undefined if a parent in the chain isn't known.
     */
    public static regionGeometry(obj: GameObject): { position: Vector3, rotation: Quaternion } | undefined
    {
        if (obj.Position === undefined || obj.Rotation === undefined)
        {
            return undefined;
        }
        let position = new Vector3(obj.Position);
        let rotation = new Quaternion(obj.Rotation);
        let parentID = obj.ParentID ?? 0;
        // Avatar -> seat prim -> root prim at most; the limit guards against a parent loop.
        for (let depth = 0; parentID !== 0; depth++)
        {
            if (depth >= 4)
            {
                return undefined;
            }
            const parent = Avatar.findObject(obj, parentID);
            if (parent?.Position === undefined || parent.Rotation === undefined)
            {
                return undefined;
            }
            const parentRotation = new Quaternion(parent.Rotation);
            position = new Vector3(parent.Position).add(position.multiplyQuaternion(parentRotation));
            rotation = parentRotation.multiply(rotation);
            parentID = parent.ParentID ?? 0;
        }
        return { position, rotation };
    }

    public set gameObject(obj: GameObject)
    {
        if (this._gameObject !== obj)
        {
            this._gameObject = obj;
            const objs: GameObject[] = this._gameObject.region.objects.getObjectsByParent(this._gameObject.ID);
            for (const attachment of objs)
            {
                if (this._gameObject.region.options & BotOptionFlags.NoResolveAttachments)
                {
                    this.addAttachment(attachment);
                    continue;
                }
                this._gameObject.region.clientCommands.region.resolveObject(attachment, {}).then(() =>
                {
                    this.addAttachment(attachment);
                }).catch(() =>
                {
                    console.error('Failed to resolve attachment for avatar');
                });
            }
        }
    }

    public get isVisible(): boolean
    {
        return this._isVisible;
    }

    public set isVisible(value: boolean)
    {
        if (this._isVisible !== value)
        {
            this._isVisible = value;
            this.onVisibleChanged.next(this);
        }
    }

    public setTitle(newTitle: string): void
    {
        if (newTitle !== this.title)
        {
            this.title = newTitle;
            this.onTitleChanged.next(this);
        }
    }

    public getTitle(): string
    {
        return this.title;
    }

    public get position(): Vector3
    {
        if (this._isVisible && !this._seatUnresolved)
        {
            return new Vector3(this._position);
        }
        else
        {
            const pos: Vector3 = new Vector3(this._coarsePosition);
            if (pos.z === 1020 && this._position.z > 1020)
            {
                pos.z = this._position.z;
            }
            return pos;
        }
    }

    public set coarsePosition(pos: Vector3)
    {
        const oldPos = this._coarsePosition;
        this._coarsePosition = pos;
        if (!this._isVisible || this._seatUnresolved)
        {
            if (pos.distance(oldPos) > 0.0001)
            {
                this.onMoved.next(this);
            }
        }
    }

    public getRotation(): Quaternion
    {
        return new Quaternion(this.rotation);
    }

    public processObjectUpdate(obj: GameObject): void
    {
        if (obj !== this._gameObject)
        {
            this.gameObject = obj;
        }
        if (obj.Position !== undefined && obj.Rotation !== undefined)
        {
            const geometry = Avatar.regionGeometry(obj);
            if (geometry !== undefined)
            {
                this._seatUnresolved = false;
                this.setGeometry(geometry.position, geometry.rotation);
            }
            else
            {
                // Seated on an object we don't have: leave the position to the coarse updates
                // rather than report the offset from the seat as a place in the region.
                this._seatUnresolved = true;
            }
        }
        const lnTitle = obj.NameValue.get('Title');
        if (lnTitle !== undefined)
        {
           this.setTitle(lnTitle.value);
        }
        this.isVisible = true;
    }

    public setGeometry(position: Vector3, rotation: Quaternion): void
    {
        const oldPosition = this._position;
        const oldRotation = this.rotation;

        this._position = new Vector3(position);
        this._coarsePosition = new Vector3(position);
        this.rotation = new Quaternion(rotation);

        const rotDist = new Quaternion(this.rotation).angleBetween(oldRotation);
        if (position.distance(oldPosition) > 0.0001 || rotDist > 0.0001)
        {
            this.onMoved.next(this);
        }
    }

    public getAttachment(itemID: UUID): GameObject
    {
        const attachment = this.attachments.get(itemID.toString());
        if (attachment)
        {
            return attachment;
        }
        throw new Error('Attachment not found');
    }

    public getAttachments(): Map<string, GameObject>
    {
        return this.attachments;
    }

    public async waitForAttachment(itemID: UUID | string, timeout = 30000): Promise<GameObject>
    {
        return new Promise<GameObject>((resolve, reject) =>
        {
            if (typeof itemID === 'string')
            {
                itemID = new UUID(itemID);
            }
            try
            {
                const attach = this.getAttachment(itemID);
                resolve(attach);
            }
            catch (_ignore: unknown)
            {
                let subs: Subscription | undefined = undefined;
                let timr: NodeJS.Timeout | undefined = undefined;
                subs = this.onAttachmentAdded.subscribe((obj: GameObject) =>
                {
                    if (obj.itemID.equals(itemID))
                    {
                        if (subs !== undefined)
                        {
                            subs.unsubscribe();
                            subs = undefined;
                        }
                        if (timr !== undefined)
                        {
                            clearTimeout(timr);
                            timr = undefined;
                        }
                        resolve(obj);
                    }
                });
                timr = setTimeout(() =>
                {
                    if (subs !== undefined)
                    {
                        subs.unsubscribe();
                        subs = undefined;
                    }
                    if (timr !== undefined)
                    {
                        clearTimeout(timr);
                        timr = undefined;
                    }
                    reject(new Error('WaitForAttachment timed out'));
                }, timeout);
            }
        });
    }

    public addAttachment(obj: GameObject): void
    {
        if (obj.itemID !== undefined)
        {
            if (!this.attachments.has(obj.itemID.toString()))
            {
                this.attachments.set(obj.itemID.toString(), obj);
                this.onAttachmentAdded.next(obj);
            }
        }
    }

    public removeAttachment(obj: GameObject): void
    {
        const attachItemID = obj.NameValue.get('AttachItemID');
        if (attachItemID !== undefined)
        {
            const itemID = new UUID(attachItemID.value);
            if (this.attachments.has(itemID.toString()))
            {
                this.onAttachmentRemoved.next(obj);
                this.attachments.delete(itemID.toString());
            }
        }
    }

    public coarseLeftRegion(): void
    {
        this.onLeftRegion.next(this);
    }

    private static findObject(obj: GameObject, localID: number): GameObject | undefined
    {
        try
        {
            return obj.region.objects.getObjectByLocalID(localID);
        }
        catch (_e: unknown)
        {
            return undefined;
        }
    }
}
