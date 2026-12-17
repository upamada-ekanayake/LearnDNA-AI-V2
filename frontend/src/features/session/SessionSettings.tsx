"use client";

import { useEffect, useRef, useState } from "react";
import { SettingsIcon, TrashIcon } from "@/components/icons";
import Button from "@/components/kit/Button";
import Dialog from "@/components/kit/Dialog";

interface Props {
  /** Deletes the session. Resolves true when it is gone, false when it failed (the page shows the error). */
  onDelete: () => Promise<boolean>;
}

/** A compact button that opens the session settings dialog. Deleting the session needs a second confirmation. */
export default function SessionSettings({ onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
    else if (wasConfirming.current) deleteRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  function close() {
    setOpen(false);
    setConfirming(false);
  }

  async function confirm() {
    setDeleting(true);
    const ok = await onDelete();
    setDeleting(false);
    if (!ok) close();
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <SettingsIcon />
        Session settings
      </Button>
      {open ? (
        <Dialog title="Session settings" onClose={close}>
          <p className="m-0 text-slate-800">
            Removes your material, answers and progress from the server. Text already sent to a model provider cannot be
            recalled. On the free tier the provider may keep and review text you send. Do not enter personal or confidential material.
          </p>
          {confirming ? (
            <div role="group" aria-label="Confirm deletion" className="space-y-3 rounded-xl border border-gap-300 bg-gap-50 p-4">
              <p className="m-0 font-semibold text-gap-800">Delete this session and everything in it?</p>
              <div className="flex flex-wrap gap-3">
                <Button ref={confirmRef} variant="danger" onClick={() => void confirm()} disabled={deleting}>
                  Yes, delete
                </Button>
                <Button variant="secondary" onClick={() => setConfirming(false)} disabled={deleting}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button ref={deleteRef} variant="danger-outline" onClick={() => setConfirming(true)}>
              <TrashIcon />
              Delete session
            </Button>
          )}
        </Dialog>
      ) : null}
    </>
  );
}
