import { useEffect, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/auth/AuthProvider";
import { AvatarCropper } from "@/components/AvatarCropper";
import { UserAvatar } from "@/components/UserIdentity";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InfoBanner } from "@/components/ui/info-banner";
import { deleteAvatar, readCustomAvatar, renderAvatar, uploadAvatar } from "@/lib/avatars";
import { isDemoMode } from "@/lib/demoMode";
import { blobToDataUrl, initialFraming, loadThumbnailSource, type Framing } from "@/lib/thumbnails";

// Pick, frame and save a profile picture, or remove the one you set. Borrows the
// thumbnail picker's image loading and framing, in a square.
export function ProfilePictureDialog({ open, onOpenChange, name }: { open: boolean; onOpenChange: (open: boolean) => void; name: string }) {
  const { user, profile, updateAvatar } = useAuth();
  const [picked, setPicked] = useState<{ bitmap: ImageBitmap; framing: Framing } | null>(null);
  const [custom, setCustom] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Start fresh each time it opens, and find out whether a custom picture is set.
  useEffect(() => {
    if (!open || !user) return;
    setPicked(null); setRemoving(false); setFormError(null);
    let active = true;
    void readCustomAvatar(user.id).then((url) => { if (active) setCustom(url); });
    return () => { active = false; };
  }, [open, user]);

  // Free the decoded image when it is replaced or the dialog closes (not on every framing change).
  const bitmap = picked?.bitmap;
  useEffect(() => () => bitmap?.close(), [bitmap]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setFormError(null);
    try {
      const bitmap = await loadThumbnailSource(file);
      setPicked({ bitmap, framing: initialFraming });
      setRemoving(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "That image could not be used.");
    }
  }

  async function save() {
    if (!user || saving) return;
    setSaving(true);
    setFormError(null);
    let uploaded: string | null = null;
    try {
      if (picked) {
        const blob = await renderAvatar(picked.bitmap, picked.framing);
        uploaded = isDemoMode ? await blobToDataUrl(blob) : await uploadAvatar(user.id, blob);
        await updateAvatar(uploaded);
      } else if (removing) {
        await updateAvatar(null);
      }
      if (!isDemoMode) void deleteAvatar(custom);
      toast.success(picked ? "Profile picture updated" : "Profile picture removed");
      onOpenChange(false);
    } catch (error) {
      if (uploaded && !isDemoMode) void deleteAvatar(uploaded);
      setFormError(error instanceof Error ? error.message : "The picture could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const changed = Boolean(picked) || removing;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Profile picture</DialogTitle>
          <DialogDescription>Shown beside your name on comments and prototypes.</DialogDescription>
        </DialogHeader>
        {picked
          ? <AvatarCropper bitmap={picked.bitmap} framing={picked.framing} onChange={(framing) => setPicked((current) => current ? { ...current, framing } : current)} />
          : <div className="flex flex-col items-center gap-2">
              <UserAvatar id={removing ? null : user?.id} name={name} src={removing ? null : profile?.avatar_url} className="h-24 w-24 text-3xl" />
              {removing ? <p className="text-center text-xs text-abyss-5">Goes back to your sign-in photo, or your initials, when you save.</p> : null}
            </div>}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded border border-carbon-3 px-3 text-sm text-abyss-9 hover:bg-carbon-1 focus-within:ring-2 focus-within:ring-abyss-5"><ImagePlus className="h-4 w-4" />{picked ? "Choose a different image" : custom ? "Replace image" : "Upload image"}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = ""; }} /></label>
          {custom && !removing ? <Button type="button" variant="secondary" onClick={() => { setPicked(null); setRemoving(true); }}><Trash2 className="h-4 w-4" />Remove</Button> : null}
        </div>
        {formError ? <InfoBanner type="danger">{formError}</InfoBanner> : null}
        <DialogFooter>
          <Button type="button" variant="secondary" size="lg" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" size="lg" onClick={() => void save()} disabled={saving || !changed}>{saving ? <Loader2 className="animate-spin" /> : null}{saving ? "Saving…" : "Save picture"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
