"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Menu, X, Search, ChevronRight } from "lucide-react";

type Item = {
  href: string;
  label: string;
  group: string;
  active: boolean;
  icon: ReactNode;
};
export function DashboardNavigation({
  items,
  name,
  role,
  account,
}: {
  items: Item[];
  name: string;
  role: string;
  account: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const filtered = items.filter((item) =>
    item.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const groups = [...new Set(filtered.map((item) => item.group))];
  return (
    <aside
      className={`workspace-navigation ${open ? "is-open" : ""}`}
      aria-label="Dashboard navigation"
    >
      <div className="workspace-nav-heading">
        <Link href={items[0]?.href || "/dashboard"} className="workspace-logo">
          <span>G</span>
          <div>
            <strong>GUXPO</strong>
            <small>{role}</small>
          </div>
        </Link>
        <button
          className="workspace-menu-toggle"
          type="button"
          aria-expanded={open}
          aria-controls="workspace-menu"
          onClick={() => setOpen(!open)}
          aria-label={open ? "Close dashboard menu" : "Open dashboard menu"}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      <div className="workspace-mobile-current">
        {items.find((item) => item.active)?.label || "Dashboard"}
      </div>
      <div className="workspace-nav-body" id="workspace-menu">
        <label className="workspace-nav-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a section"
            aria-label="Find a dashboard section"
          />
        </label>
        <nav>
          {groups.map((group) => (
            <div className="workspace-nav-group" key={group}>
              {group && <p>{group}</p>}
              {filtered
                .filter((item) => item.group === group)
                .map((item) => (
                  <Link
                    key={item.href}
                    className={item.active ? "active" : ""}
                    href={item.href}
                    aria-current={item.active ? "page" : undefined}
                    onClick={() => {
                      setOpen(false);
                      setQuery("");
                    }}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                    {item.active && (
                      <ChevronRight size={14} aria-hidden="true" />
                    )}
                  </Link>
                ))}
            </div>
          ))}
        </nav>
        {!filtered.length && (
          <p className="workspace-nav-empty">No matching sections.</p>
        )}
        <div className="workspace-nav-account">
          <span className="workspace-avatar">
            {name.slice(0, 1).toUpperCase() || "U"}
          </span>
          <div>
            <strong>{name}</strong>
            <small>{role}</small>
          </div>
          {account}
        </div>
        <Link className="workspace-back-site" href="/">
          View public website <ChevronRight size={14} />
        </Link>
      </div>
    </aside>
  );
}
