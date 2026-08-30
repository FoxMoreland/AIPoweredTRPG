import { useState, type FormEvent } from 'react';

import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { ErrorPanel, Input, Label } from '../../components/ui/primitives';
import { errorMessage } from '../../lib/api';
import { useAuthorPasswordMutation } from './api';

interface AuthorDialogProps {
  mode: 'setup' | 'unlock';
  onClose: () => void;
  onUnlocked: () => void;
}

export function AuthorDialog({ mode, onClose, onUnlocked }: AuthorDialogProps) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const submit = useAuthorPasswordMutation(mode);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit.mutate(
      { password, ...(mode === 'setup' ? { confirmation } : {}) },
      { onSuccess: () => onUnlocked() },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="w-[min(92vw,28rem)]">
        <DialogHeader>
          <DialogTitle>{mode === 'setup' ? '设置作者密码' : '解锁作者视角'}</DialogTitle>
          <DialogDescription>
            {mode === 'setup'
              ? '密码至少12个字符，只在本机保存Scrypt盐和哈希。'
              : '作者视角会展示可能剧透的完整记忆。'}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <Label className="flex flex-col gap-1.5">
            <span>作者密码</span>
            <Input
              type="password"
              minLength={12}
              required
              autoFocus
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Label>
          {mode === 'setup' && (
            <Label className="flex flex-col gap-1.5">
              <span>再次输入</span>
              <Input
                type="password"
                minLength={12}
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </Label>
          )}
          {submit.isError && submit.error && <ErrorPanel message={errorMessage(submit.error)} />}
          <div className="flex justify-end gap-2">
            <Button type="button" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={submit.isPending}>
              {mode === 'setup' ? '设置并解锁' : '解锁'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
