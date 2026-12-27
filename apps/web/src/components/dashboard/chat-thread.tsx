"use client";

/**
 * One open conversation: messages, composer, and the ways to put a file in it.
 *
 * The message list is Stream's. What is added here is what it leaves out: the
 * list stays at its end when something around or inside it changes size, and an
 * image can be pasted or dropped anywhere on the conversation.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { Channel as StreamChannel, StreamChat } from "stream-chat";
import {
  Channel,
  ChannelHeader,
  Chat,
  MessageComposer,
  MessageList,
  Window,
  WithDragAndDropUpload,
} from "stream-chat-react";
import "stream-chat-react/dist/css/index.css";
import { pastedFiles } from "@/lib/pasted-files";

/** Closer than this to the end counts as being at the end. */
const AT_END_PX = 60;

/**
 * Stream follows the end of the list for two seconds after a message and then
 * stops, so a photo that loads late, or the deal card arriving above, leaves the
 * newest message out of sight. This follows until the reader scrolls away.
 */
function useStayAtEnd(root: React.RefObject<HTMLDivElement | null>, cid: string) {
  useLayoutEffect(() => {
    const host = root.current;
    if (!host) return;
    let list: HTMLElement | null = null;
    let atEnd = true;
    let height = 0;
    let content = 0;
    const onScroll = () => {
      // The list also moves when it, or what is in it, changes size, and that is
      // heard here before it is heard below. Only the reader's own scroll counts.
      if (!list || list.clientHeight !== height || list.scrollHeight !== content) return;
      atEnd = list.scrollHeight - list.clientHeight - list.scrollTop < AT_END_PX;
    };
    const follow = () => {
      if (!list) return;
      height = list.clientHeight;
      content = list.scrollHeight;
      if (atEnd) list.scrollTop = content;
    };
    const sizes = new ResizeObserver(follow);
    // Stream puts the list in a moment after the conversation, so it is not
    // there yet the first time this looks.
    const attach = () => {
      const found = host.querySelector<HTMLElement>(".str-chat__message-list");
      if (found === list) return;
      sizes.disconnect();
      list?.removeEventListener("scroll", onScroll);
      list = found;
      if (!list) return;
      atEnd = true;
      sizes.observe(list);
      // The column of messages; what wraps it keeps the list's own height.
      const column = list.querySelector(".str-chat__ul");
      if (column) sizes.observe(column);
      list.addEventListener("scroll", onScroll, { passive: true });
      follow();
    };
    const arrivals = new MutationObserver(attach);
    arrivals.observe(host, { childList: true, subtree: true });
    attach();
    return () => {
      arrivals.disconnect();
      sizes.disconnect();
      list?.removeEventListener("scroll", onScroll);
    };
  }, [root, cid]);
}

function Body({ title, cid, offline }: { title: string; cid: string; offline: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useStayAtEnd(root, cid);
  return (
    <div ref={root} className="contents">
      <Window>
        {/* Title comes from our data, not the channel, so each side sees the
            OTHER person. Never undefined: Stream would fall back to the shared
            channel name, which is wrong for one of the two. */}
        <ChannelHeader title={title} />
        {offline && (
          <p role="status" className="bg-surface-muted px-4 py-1.5 text-center text-xs font-semibold text-content-soft">
            You are offline. Showing saved messages.
          </p>
        )}
        <MessageList />
        <MessageComposer focus />
      </Window>
    </div>
  );
}

export function ChatThread({
  client,
  channel,
  title,
  offline,
}: {
  client: StreamChat;
  channel: StreamChannel;
  title: string;
  offline: boolean;
}) {
  // A card with the page's picture and title, while the link is being typed.
  useEffect(() => {
    channel.messageComposer.updateConfig({ linkPreviews: { enabled: true } });
  }, [channel]);

  // On the document, so it works before the message box has been clicked.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const at = e.target as HTMLElement | null;
      const typingElsewhere = at?.closest?.("input, textarea, [contenteditable=true]") && !at.closest(".str-chat__message-textarea");
      if (typingElsewhere) return;
      const files = pastedFiles(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      void channel.messageComposer.attachmentManager.uploadFiles(files);
    };
    // A file let go outside the conversation would otherwise replace the page.
    const keepPage = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    document.addEventListener("paste", onPaste, true);
    window.addEventListener("dragover", keepPage);
    window.addEventListener("drop", keepPage);
    return () => {
      document.removeEventListener("paste", onPaste, true);
      window.removeEventListener("dragover", keepPage);
      window.removeEventListener("drop", keepPage);
    };
  }, [channel]);

  // One `Chat` for every conversation: it takes a moment to set itself up.
  return (
    <Chat client={client}>
      <Channel channel={channel}>
        <WithDragAndDropUpload className="flex h-full min-h-0 w-full flex-1 flex-col">
          <Body title={title} cid={channel.cid} offline={offline} />
        </WithDragAndDropUpload>
      </Channel>
    </Chat>
  );
}
