"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { BookingConversation, BookingMessage } from "@/lib/booking-chat";
import { createClient } from "@/lib/supabase/client";
import StatusBadge from "@/components/status-badge";
import styles from "./booking-chat.module.css";

function timeLabel(value: string) {
  return new Date(value).toLocaleString("en-ZA", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg",
  });
}

function mergeMessages(existing: BookingMessage[], incoming: BookingMessage[]) {
  return [...new Map([...existing, ...incoming].map(message => [message.id, message])).values()]
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

export default function BookingChat({ initial }: { initial: BookingConversation }) {
  const supabase = useMemo(() => createClient(), []);
  const [chat, setChat] = useState<BookingConversation | null>(initial);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [savingBlock, setSavingBlock] = useState(false);
  const requestNumber = useRef(0);
  const checking = useRef(false);
  const ended = useRef(false);
  const sendAttempt = useRef<{ id: string; body: string } | null>(null);
  const transcript = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const heightBeforePaging = useRef<number | null>(null);
  const dashboard = initial.viewer_role === "handyman" ? "/handyman?section=bookings" : "/account";

  const closeChat = useCallback(() => {
    ended.current = true;
    sendAttempt.current = null;
    setChat(null);
    setDraft("");
    setError("");
  }, []);

  const refresh = useCallback(async () => {
    if (ended.current) return;
    const check = ++requestNumber.current;
    checking.current = true;
    try {
      const { data, error: refreshError } = await supabase.rpc("get_booking_chat", { p_offer_id: initial.offer_id });
      if (check !== requestNumber.current || ended.current) return;
      if (refreshError?.code === "42501") {
        closeChat();
      } else if (refreshError || !data) {
        setRefreshFailed(true);
      } else {
        setRefreshFailed(false);
        const next = data as BookingConversation;
        if (next.chat_id !== initial.chat_id) {
          closeChat();
          return;
        }
        if (next.chat_blocked) {
          setDraft("");
          sendAttempt.current = null;
        }
        setChat(previous => {
          if (!previous) return null;
          if (next.chat_blocked) return next;
          const joined = next.messages.some(message => previous.messages.some(old => old.id === message.id));
          return joined ? {
            ...next, messages: mergeMessages(previous.messages, next.messages), has_older: previous.has_older,
          } : next;
        });
      }
    } catch {
      if (check === requestNumber.current && !ended.current) setRefreshFailed(true);
    } finally {
      if (check === requestNumber.current) checking.current = false;
    }
  }, [closeChat, initial.chat_id, initial.offer_id, supabase]);

  useEffect(() => {
    const refreshVisible = () => {
      if (!document.hidden && !checking.current) void refresh();
    };
    const timer = window.setInterval(refreshVisible, 5500);
    const updates = supabase.channel("booking-chat-" + initial.chat_id)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "notifications", filter: "job_id=eq." + initial.job_id,
      }, refreshVisible)
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "jobs", filter: "id=eq." + initial.job_id,
      }, refreshVisible)
      .subscribe();
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
      void supabase.removeChannel(updates);
    };
  }, [initial.chat_id, initial.job_id, refresh, supabase]);

  useEffect(() => {
    const unread = chat?.messages.filter(message => message.unread).slice(-50).map(message => message.id) ?? [];
    if (!unread.length || document.hidden) return;
    void supabase.rpc("mark_booking_chat_read", { p_chat_id: initial.chat_id, p_message_ids: unread }).then(({ error: readError }) => {
      if (readError) return;
      setChat(current => current ? {
        ...current, messages: current.messages.map(message => unread.includes(message.id) ? { ...message, unread: false } : message),
      } : null);
    }, () => {});
  }, [chat?.messages, initial.chat_id, supabase]);

  useLayoutEffect(() => {
    const list = transcript.current;
    if (!list) return;
    if (heightBeforePaging.current !== null) {
      list.scrollTop += list.scrollHeight - heightBeforePaging.current;
      heightBeforePaging.current = null;
    } else if (atEnd.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [chat?.messages]);

  async function showEarlier() {
    const before = chat?.messages[0]?.id;
    if (!before || loadingOlder || chat?.chat_blocked) return;
    setLoadingOlder(true);
    setError("");
    try {
      const { data, error: pageError } = await supabase.rpc("get_booking_chat", {
        p_offer_id: initial.offer_id, p_before_message_id: before,
      });
      if (pageError?.code === "42501") {
        closeChat();
      } else if (pageError || !data) {
        setError("Earlier messages couldn’t load. Please try again.");
      } else {
        const page = data as BookingConversation;
        if (page.chat_id !== initial.chat_id) {
          closeChat();
          return;
        }
        heightBeforePaging.current = transcript.current?.scrollHeight ?? null;
        setChat(current => {
          if (!current || current.chat_blocked) return current;
          if (page.chat_blocked) return page;
          return { ...current, messages: mergeMessages(page.messages, current.messages), has_older: page.has_older };
        });
      }
    } catch {
      setError("Earlier messages couldn’t load. Please try again.");
    } finally {
      setLoadingOlder(false);
    }
  }

  async function changeBlock() {
    if (!chat || savingBlock) return;
    const blocked = !chat.blocked_by_viewer;
    setSavingBlock(true);
    setError("");
    try {
      const { error: blockError } = await supabase.rpc("set_booking_chat_block", {
        p_chat_id: initial.chat_id,
        p_blocked: blocked,
      });
      if (blockError?.code === "42501") {
        closeChat();
        return;
      }
      if (blockError) throw blockError;
      if (blocked) {
        sendAttempt.current = null;
        setDraft("");
        setChat(current => current && {
          ...current, can_send: false, chat_blocked: true, blocked_by_viewer: true, messages: [], has_older: false,
        });
      }
      await refresh();
    } catch {
      setError("We couldn’t update messaging. Please try again.");
    } finally {
      setSavingBlock(false);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (sending || !chat?.can_send || !body) return;
    if (sendAttempt.current?.body !== body) sendAttempt.current = { id: crypto.randomUUID(), body };
    setError("");
    setSending(true);
    try {
      const { error: sendError } = await supabase.rpc("send_booking_chat_message", {
        p_chat_id: initial.chat_id, p_message_id: sendAttempt.current.id, p_body: body,
      });
      if (sendError?.code === "42501") {
        closeChat();
      } else if (sendError) {
        setError(sendError.code === "22023" ? sendError.message : "Your message couldn’t be confirmed. Please try again.");
        if (sendError.code === "22023") await refresh();
      } else {
        sendAttempt.current = null;
        setDraft("");
        atEnd.current = true;
        await refresh();
      }
    } catch {
      setError("Your message couldn’t be confirmed. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return <main className="request-page">
    <div className={`container request-shell ${styles.shell}`}>
      <nav className={styles.topActions} aria-label="Booking chat navigation">
        <Link href={dashboard} prefetch={false} className="btn btn-outline-dark">Back to bookings</Link>
      </nav>
      {!chat ? <section className="request-card">
        <h1>Booking chat has ended</h1>
        <p>Use <Link href="/support">HGO Support</Link> for help with a closed booking.</p>
      </section> : <>
        <header className={styles.heading}>
          <h1>Booking chat</h1>
          <p>{chat.job_title} · {chat.other_name || (chat.viewer_role === "customer" ? "Handyman" : "Customer")}</p>
        </header>

        <section className={`request-card ${styles.updates}`} aria-label="Booking updates">
          <div className={styles.updateHeading}><h2>Booking updates</h2><StatusBadge status={chat.status} /></div>
          <ul>
            <li>Booking confirmed{chat.confirmed_at && <small>{timeLabel(chat.confirmed_at)}</small>}</li>
            {chat.en_route_at && <li>Handyman on the way<small>{timeLabel(chat.en_route_at)}</small></li>}
            {chat.arrived_at && <li>Handyman reported arrival<small>{timeLabel(chat.arrived_at)}</small></li>}
            {chat.status === "in_progress" && <li>Work started</li>}
            {chat.status === "under_review" && <li>Booking paused for safety review</li>}
          </ul>
          <div className={styles.topActions}>
            {chat.status !== "under_review" && <Link href={`/support?safety=${chat.job_id}`} className="btn btn-safety">Safety concern</Link>}
            <Link href={`/support?job=${chat.job_id}`} className="btn btn-outline-dark">Get help</Link>
          </div>
        </section>

        <section className={`request-card ${styles.chat}`} aria-label="Booking messages">
          <h2>Messages</h2>
          <div className={styles.topActions}>
            <Link href={`/support?job=${chat.job_id}&report=chat`} className="btn btn-outline-dark">Report chat</Link>
            {typeof chat.chat_blocked === "boolean" &&
              <button type="button" className="btn btn-outline-dark" disabled={savingBlock} onClick={() => void changeBlock()}>
                {savingBlock ? "Saving…" : chat.blocked_by_viewer ? "Unblock messages" : "Block messages"}
              </button>}
          </div>
          {chat.chat_blocked ? <p role="status" className="privacy-note">
            {chat.blocked_by_viewer ? "You’ve blocked messages with this person." : "Messaging is unavailable for this booking."}
          </p> : <p className="form-hint">Messages are available while the booking is active.</p>}
          {chat.has_older && <button type="button" className="btn btn-outline-dark" disabled={loadingOlder} onClick={() => void showEarlier()}>
            {loadingOlder ? "Loading…" : "Load earlier messages"}
          </button>}
          {chat.chat_blocked ? null : chat.messages.length === 0 ? <p className={styles.empty}>Start the conversation when you’re ready.</p> :
            <ol ref={transcript} className={styles.transcript} aria-label="Chat history" tabIndex={0}
              onScroll={event => {
                const list = event.currentTarget;
                atEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < 50;
              }}>
              {chat.messages.map(message => <li key={message.id} className={message.mine ? styles.mine : styles.theirs}>
                <div className={styles.bubble}>
                  <span>{message.mine ? "You" : chat.other_name || (chat.viewer_role === "customer" ? "Handyman" : "Customer")}</span>
                  <p>{message.body}</p>
                  <time dateTime={message.created_at}>{timeLabel(message.created_at)}</time>
                </div>
              </li>)}
            </ol>}
          {error && <p className="form-error" role="alert">{error}</p>}
          {refreshFailed && <p className="form-hint" role="status">Waiting to refresh the chat. Check your connection.</p>}
          {chat.can_send ? <form className={styles.composer} onSubmit={send}>
            <label className="field-label" htmlFor="booking-chat-message">Your message</label>
            <textarea id="booking-chat-message" rows={2} maxLength={2000}
              value={draft} onChange={event => setDraft(event.target.value)} disabled={sending} />
            <button type="submit" className="btn btn-orange" disabled={sending || !draft.trim()}>
              {sending ? "Sending…" : "Send message"}
            </button>
          </form> : !chat.chat_blocked && <p className="privacy-note">Messaging is paused for this booking. Use Get help to contact HGO Support.</p>}
        </section>
      </>}
    </div>
  </main>;
}
