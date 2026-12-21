import { ext } from "./browser-api";
import { type TorrentWebUI } from "../models/webui";
import OnClickData = chrome.contextMenus.OnClickData;
import Tab = chrome.tabs.Tab;
import { type IPreAddTorrentMessage, PreAddTorrentMessage } from "../models/messages";
import { type TorrentDownloadContext } from "./download";
import { addTorrentToWebUiById, dispatchPartialAdd, dispatchPreAddTorrent, dispatchTorrentDetails } from "./messaging";
import { loadWebUis } from "./webuis";

const PARENT_MENU_ID = "server-main";
const SEND_ALL_MENU_ID = "server-all";
const SEPARATOR_MENU_ID = "sendall-separator";
const DETAILS_SEPARATOR_MENU_ID = "details-separator";
const DETAILS_MENU_ID = "torrent-details";
const PARTIAL_MENU_ID = "partial-main";
const PER_SERVER_MENU_PREFIX = "server-";
const PARTIAL_PER_SERVER_MENU_PREFIX = "partial-server-";
const TORRENT_FILE_URL_PATTERNS = ["*://*/*"];

export function registerContextMenuClickListener(): void {
    ext.contextMenus.onClicked.addListener((onClickData: OnClickData, tab?: Tab) => {
        handleContextMenuClick(onClickData, tab)
            .catch(error => console.error("Context menu click failed", error));
    });
}

let pendingRefresh: Promise<void> = Promise.resolve();

export function refreshContextMenu(allWebUis: TorrentWebUI[]): Promise<void> {
    pendingRefresh = pendingRefresh
        .catch(() => undefined)
        .then(() => rebuildContextMenu(allWebUis));
    return pendingRefresh;
}

async function rebuildContextMenu(allWebUis: TorrentWebUI[]): Promise<void> {
    await ext.contextMenus.removeAll();

    createMenuItem({
        id: PARENT_MENU_ID,
        title: "Add to Remote WebUI",
        contexts: ["link"]
    });

    allWebUis.forEach((webUi, index) => {
        createMenuItem({
            id: `${PER_SERVER_MENU_PREFIX}${index}`,
            title: webUi.name || "Unnamed WebUI",
            contexts: ["link"],
            parentId: PARENT_MENU_ID
        });
    });

    if (allWebUis.length > 1) {
        createMenuItem({ id: SEPARATOR_MENU_ID, type: "separator", contexts: ["link"], parentId: PARENT_MENU_ID });
        createMenuItem({
            id: SEND_ALL_MENU_ID,
            title: "send to all",
            contexts: ["link"],
            parentId: PARENT_MENU_ID
        });
    }

    if (allWebUis.length > 0) {
        createMenuItem({ id: DETAILS_SEPARATOR_MENU_ID, type: "separator", contexts: ["link"], parentId: PARENT_MENU_ID });
        createPartialAddMenu(allWebUis);
    }
    createMenuItem({
        id: DETAILS_MENU_ID,
        title: "View torrent details",
        contexts: ["link"],
        parentId: PARENT_MENU_ID
    });
}

function createPartialAddMenu(allWebUis: TorrentWebUI[]): void {
    createMenuItem({
        id: PARTIAL_MENU_ID,
        title: "Add partially",
        contexts: ["link"],
        targetUrlPatterns: TORRENT_FILE_URL_PATTERNS,
        parentId: PARENT_MENU_ID
    });

    allWebUis.forEach((webUi, index) => {
        const title = webUi.name || "Unnamed WebUI";
        createMenuItem({
            id: `${PARTIAL_PER_SERVER_MENU_PREFIX}${index}`,
            title: webUi.isPartialAddSupported ? title : `${title} (not supported)`,
            enabled: webUi.isPartialAddSupported,
            contexts: ["link"],
            targetUrlPatterns: TORRENT_FILE_URL_PATTERNS,
            parentId: PARTIAL_MENU_ID
        });
    });
}

function createMenuItem(properties: chrome.contextMenus.CreateProperties): void {
    ext.contextMenus.create(properties, () => {
        if (ext.runtime.lastError) {
            console.error(`Failed creating context menu item ${properties.id}`, ext.runtime.lastError.message);
        }
    });
}

async function handleContextMenuClick(onClickData: OnClickData, tab?: Tab): Promise<void> {
    const menuItemId = onClickData.menuItemId.toString();
    const url = onClickData.linkUrl ?? "";
    const context = resolveDownloadContext(onClickData, tab);

    if (menuItemId === DETAILS_MENU_ID) {
        await dispatchTorrentDetails(url, await resolveWindowId(tab), context);
        return;
    }
    const isPartialAdd = menuItemId.startsWith(PARTIAL_PER_SERVER_MENU_PREFIX);
    if (!isPartialAdd && !menuItemId.startsWith(PER_SERVER_MENU_PREFIX)) {
        return;
    }

    const targetWebUis = resolveTargetWebUis(menuItemId, await loadWebUis());
    if (targetWebUis.length === 0) {
        console.warn("Context menu clicked, but no matching WebUI is configured.", menuItemId);
        return;
    }

    const [singleTarget] = targetWebUis;
    if (isPartialAdd && singleTarget) {
        await dispatchPartialAdd(singleTarget, url, await resolveWindowId(tab), context);
        return;
    }
    if (targetWebUis.length === 1 && singleTarget) {
        const preAddTorrentMessage: IPreAddTorrentMessage = {
            action: PreAddTorrentMessage.action,
            webUiId: singleTarget.settings.id,
            url
        };
        await dispatchPreAddTorrent(preAddTorrentMessage, await resolveWindowId(tab), context);
        return;
    }

    targetWebUis.forEach(webUi => addTorrentToWebUiById(webUi.settings.id, url, null, context));
}

function resolveTargetWebUis(menuItemId: string, allWebUis: TorrentWebUI[]): TorrentWebUI[] {
    if (menuItemId === SEND_ALL_MENU_ID) {
        return allWebUis;
    }
    const index = Number.parseInt(menuItemId.slice(menuItemId.lastIndexOf("-") + 1), 10);
    const webUiAtIndex = Number.isInteger(index) ? allWebUis[index] : undefined;
    return webUiAtIndex ? [webUiAtIndex] : [];
}

function resolveDownloadContext(onClickData: OnClickData, tab?: Tab): TorrentDownloadContext {
    return {
        tabId: tab?.id ?? null,
        frameId: onClickData.frameId ?? 0,
        pageUrl: onClickData.frameUrl ?? onClickData.pageUrl ?? tab?.url ?? null
    };
}

async function resolveWindowId(tab?: Tab): Promise<number> {
    if (tab?.windowId !== undefined) {
        return tab.windowId;
    }
    return (await ext.windows.getLastFocused()).id ?? 0;
}
