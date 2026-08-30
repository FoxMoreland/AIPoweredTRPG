import { Copy, LoaderCircle, Plus, Trash2 } from 'lucide-react';
import type { ModelProfileSummary } from '@aipowered-trpg/domain';

import { Button } from '../../components/ui/button';
import { Label, Select } from '../../components/ui/primitives';

/** 方案切换工具栏：当前方案下拉 + 新建/复制/删除。 */
export function ProfileToolbar({
  profileId,
  profiles,
  switching,
  duplicating,
  deleting,
  onSelect,
  onNew,
  onDuplicate,
  onDelete,
}: {
  profileId: string | null;
  profiles: ModelProfileSummary[];
  switching: boolean;
  duplicating: boolean;
  deleting: boolean;
  onSelect: (value: string) => void;
  onNew: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="panel flex flex-wrap items-end justify-between gap-4 px-4 py-3.5">
      <div className="min-w-64 space-y-1.5">
        <Label>当前方案</Label>
        <Select
          value={profileId ?? ''}
          disabled={switching}
          onChange={(event) => onSelect(event.target.value)}
        >
          <option value="">新建方案</option>
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.active ? '● ' : ''}
              {profile.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={onNew}>
          <Plus size={15} /> 新建
        </Button>
        <Button type="button" disabled={!profileId || duplicating} onClick={onDuplicate}>
          {duplicating ? <LoaderCircle className="animate-spin" size={15} /> : <Copy size={15} />}
          复制
        </Button>
        <Button type="button" variant="danger" disabled={!profileId || deleting} onClick={onDelete}>
          {deleting ? <LoaderCircle className="animate-spin" size={15} /> : <Trash2 size={15} />}
          删除
        </Button>
      </div>
    </div>
  );
}
