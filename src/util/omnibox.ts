import { ext } from "./browser-api";
import { type RTASettings } from "../models/settings";
import { type TorrentWebUI } from "../models/webui";
import { PreAddTorrentMessage } from "../models/messages";
import { dispatchPreAddTorrent } from "./messaging";
import { showNotification } from "./notifications";
import { isFirefox } from "./platform";
import { Settings } from "./settings";
import { initiateWebUis } from "./webuis";

const LINK_PATTERN = /^(magnet:|https?:\/\/)/i;
const USAGE_HINT = "Enter a magnet or torrent link, optionally followed by a client name";

type SuggestCallback = (suggestions: chrome.omnibox.SuggestResult[]) => void;

interface OmniboxInput {
    link: string | null;
    clientQuery: string;
}

export function registerOmniboxListeners(): void {
    ext.omnibox.onInputStarted.addListener(() => setDefaultDescription(USAGE_HINT));

    ext.omnibox.onInputChanged.addListener((text, suggest) => {
        suggestTargets(text, suggest)
            .catch(error => console.error("Failed to build omnibox suggestions", error));
    });

    ext.omnibox.onInputEntered.addListener(text => {
        addTorrentFromInput(text)
            .catch(error => console.error("Failed to add torrent from the omnibox", error));
    });
}

export function parseOmniboxInput(text: string): OmniboxInput {
    const words = text.trim().split(/\s+/);
    const linkIndex = words.findIndex(word => LINK_PATTERN.test(word));
    return {
        link: words[linkIndex] ?? null,
        clientQuery: words.filter((_word, index) => index !== linkIndex).join(" ")
    };
}

export function findMatchingWebUis(clientQuery: string, allWebUis: TorrentWebUI[]): TorrentWebUI[] {
    const query = normalizeName(clientQuery);
    if (!query) {
        return allWebUis.slice(0, 1);
    }

    const exactMatches = allWebUis.filter(webUi => normalizeName(webUi.name) === query);
    if (exactMatches.length > 0) {
        return exactMatches;
    }

    const webUiAtPosition = /^\d+$/.test(query) ? allWebUis[Number(query) - 1] : undefined;
    if (webUiAtPosition) {
        return [webUiAtPosition];
    }

    const prefixMatches = allWebUis.filter(webUi => normalizeName(webUi.name).startsWith(query));
    return prefixMatches.length > 0
        ? prefixMatches
        : allWebUis.filter(webUi => normalizeName(webUi.name).includes(query));
}

async function suggestTargets(text: string, suggest: SuggestCallback): Promise<void> {
    const { link, clientQuery } = parseOmniboxInput(text);
    if (!link) {
        setDefaultDescription(USAGE_HINT);
        suggest([]);
        return;
    }

    const allWebUis = await initiateWebUis(await new Settings().loadSettings());
    const matches = findMatchingWebUis(clientQuery, allWebUis);
    const target = matches.length === 1 ? matches[0] : undefined;

    setDefaultDescription(target
        ? describeTarget(target, allWebUis)
        : describeUnresolvedTarget(clientQuery, matches, allWebUis));

    const candidates = clientQuery && matches.length > 0 ? matches : allWebUis;
    suggest(candidates
        .filter(webUi => webUi !== target)
        .map(webUi => createSuggestion(link, webUi, allWebUis)));
}

function createSuggestion(link: string, webUi: TorrentWebUI, allWebUis: TorrentWebUI[]): chrome.omnibox.SuggestResult {
    return {
        content: `${link} ${uniqueReference(webUi, allWebUis)}`,
        description: formatDescription(describeTarget(webUi, allWebUis))
    };
}

async function addTorrentFromInput(text: string): Promise<void> {
    const settings = await new Settings().loadSettings();
    const { link, clientQuery } = parseOmniboxInput(text);
    if (!link) {
        notifyRejectedInput("No torrent link found", USAGE_HINT, settings);
        return;
    }

    const allWebUis = await initiateWebUis(settings);
    const matches = findMatchingWebUis(clientQuery, allWebUis);
    if (allWebUis.length > 0 && matches.length !== 1) {
        notifyRejectedInput("Torrent not added", describeUnresolvedTarget(clientQuery, matches, allWebUis), settings);
        return;
    }

    const { id: windowId } = await ext.windows.getLastFocused();
    await dispatchPreAddTorrent(
        { action: PreAddTorrentMessage.action, url: link, webUiId: matches[0]?.settings.id },
        windowId ?? 0
    );
}

function describeTarget(webUi: TorrentWebUI, allWebUis: TorrentWebUI[]): string {
    const reference = uniqueReference(webUi, allWebUis);
    const name = webUi.name.trim() || "Unnamed WebUI";
    return reference === webUi.name.trim() ? `Add torrent to ${name}` : `Add torrent to ${name} (${reference})`;
}

function describeUnresolvedTarget(clientQuery: string, matches: TorrentWebUI[], allWebUis: TorrentWebUI[]): string {
    if (allWebUis.length === 0) {
        return "No WebUI configured";
    }
    return matches.length > 1
        ? `Several clients match "${clientQuery}"`
        : `No client matches "${clientQuery}"`;
}

function uniqueReference(webUi: TorrentWebUI, allWebUis: TorrentWebUI[]): string {
    const isNameUnique = findMatchingWebUis(webUi.name, allWebUis).length === 1;
    return webUi.name.trim() && isNameUnique ? webUi.name.trim() : String(allWebUis.indexOf(webUi) + 1);
}

function notifyRejectedInput(title: string, message: string, settings: RTASettings): void {
    showNotification(title, message, true, settings.notificationsDurationMs, settings.notificationsSoundEnabled);
}

function setDefaultDescription(description: string): void {
    void ext.omnibox.setDefaultSuggestion({ description: formatDescription(description) });
}

function formatDescription(description: string): string {
    return isFirefox() ? description : escapeXml(description);
}

function escapeXml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

function normalizeName(name: string): string {
    return name.trim().replace(/\s+/g, " ").toLowerCase();
}
