"use client";

import { useState } from "react";
import { replies } from "./replies";

export default function SavedReplies() {
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState("");
  const query = search.trim().toLowerCase();
  const matches = replies.filter(reply =>
    [reply.category, reply.title, reply.body].join(" ").toLowerCase().includes(query));
  const categories = [...new Set(matches.map(reply => reply.category))];

  async function copy(title: string, body: string) {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(title);
      setManual("");
    } catch {
      setCopied("");
      setManual(title);
    }
  }

  return <>
    <div className="request-card">
      <label htmlFor="reply-search">Search saved replies</label>
      <input id="reply-search" type="search" value={search} placeholder="Search by question or keyword"
        onChange={event => setSearch(event.target.value)} />
      <p role="status">{copied && `Copied ${copied}`}</p>
    </div>
    {matches.length === 0 && <p>No replies match your search.</p>}
    {categories.map(category => <section key={category}>
      <h2>{category}</h2>
      {matches.filter(reply => reply.category === category).map(reply =>
        <details className="request-card" key={reply.title} style={{ marginBottom: 12 }}>
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>{reply.title}</summary>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{reply.body}</p>
          <button className="btn btn-navy" type="button" onClick={() => void copy(reply.title, reply.body)}>
            {copied === reply.title ? "Copied" : "Copy reply"}
          </button>
          {manual === reply.title && <>
            <p role="status">Automatic copy is unavailable. Select and copy the text below.</p>
            <textarea aria-label={`Copy ${reply.title}`} value={reply.body}
              onFocus={event => event.currentTarget.select()} readOnly rows={6} />
          </>}
        </details>
      )}
    </section>)}
  </>;
}
