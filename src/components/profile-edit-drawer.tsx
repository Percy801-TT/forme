"use client";

import { useEffect, useState } from "react";
import { AGE_OPTIONS, type AgeRange, type ProfileEditField } from "@/lib/profile-fields";

interface ProfileEditDrawerProps {
  open: boolean;
  field: ProfileEditField | null;
  name: string;
  work: string;
  ageRange: AgeRange;
  onClose: () => void;
  onSave: (field: ProfileEditField, value: string) => Promise<void>;
}

const FIELD_TITLES: Record<ProfileEditField, string> = {
  name: "Edit Name",
  work: "Edit Work",
  age: "Edit Age Range",
};

/**
 * Profile 字段编辑底部抽屉。
 */
export function ProfileEditDrawer({
  open,
  field,
  name,
  work,
  ageRange,
  onClose,
  onSave,
}: ProfileEditDrawerProps) {
  const [visible, setVisible] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [draftWork, setDraftWork] = useState(work);
  const [draftAge, setDraftAge] = useState<AgeRange>(ageRange);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setVisible(false);
      setSaved(false);
      setError(null);
      return;
    }

    setDraftName(name);
    setDraftWork(work);
    setDraftAge(ageRange);

    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, [open, field, name, work, ageRange]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  if (!open || !field) return null;

  const canSave =
    field === "name"
      ? draftName.trim().length > 0
      : field === "work"
        ? draftWork.trim().length > 0
        : Boolean(draftAge);

  async function handleSave(): Promise<void> {
    if (!field || !canSave || saving) return;

    setSaving(true);
    setError(null);

    try {
      const value =
        field === "name" ? draftName.trim() : field === "work" ? draftWork.trim() : draftAge;
      await onSave(field, value);
      setSaved(true);
      window.setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="profile-drawer" role="dialog" aria-modal="true">
      <button
        type="button"
        className="profile-drawer__overlay"
        aria-label="Close"
        onClick={() => {
          if (!saving) onClose();
        }}
      />

      <div className={`profile-drawer__panel ${visible ? "profile-drawer__panel--visible" : ""}`}>
        {saved ? (
          <p className="profile-drawer__saved">✓ Saved</p>
        ) : (
          <>
            <h2 className="profile-drawer__title">{FIELD_TITLES[field]}</h2>

            {field === "name" && (
              <input
                type="text"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                className="profile-drawer__input"
                autoFocus
              />
            )}

            {field === "work" && (
              <input
                type="text"
                value={draftWork}
                onChange={(event) => setDraftWork(event.target.value)}
                className="profile-drawer__input"
                autoFocus
              />
            )}

            {field === "age" && (
              <div className="profile-drawer__age-options">
                {AGE_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`profile-drawer__age-btn ${
                      draftAge === option ? "profile-drawer__age-btn--active" : ""
                    }`}
                    onClick={() => setDraftAge(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            )}

            {error && <p className="profile-drawer__error">{error}</p>}

            <div className="profile-drawer__actions">
              <button
                type="button"
                className="profile-drawer__cancel"
                disabled={saving}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className="profile-drawer__save"
                disabled={!canSave || saving}
                onClick={() => void handleSave()}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
