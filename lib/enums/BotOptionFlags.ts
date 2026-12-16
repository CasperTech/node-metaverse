export enum BotOptionFlags
{
    None = 0,
    LiteObjectStore = 1,
    StoreMyAttachmentsOnly = 2,
    /** Ask for missing objects with RequestMultipleObjects only, as the viewer does: no ObjectSelect and ObjectDeselect with it. */
    NoSelectMissingObjects = 4,
    /** Don't select CreateSelected prims to get their properties. */
    NoSelectCreateSelected = 8,
    /** Add avatars' attachments to them without resolving each first (a select and deselect of its whole linkset for its properties). */
    NoResolveAttachments = 16
}
