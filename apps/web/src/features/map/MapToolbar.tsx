import { LocateFixed, RefreshCw, Search } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { Input, Select } from '../../components/ui/primitives';

const scaleOptions = [
  { value: 'all', label: '全部尺度' },
  { value: 'region', label: '区域' },
  { value: 'city', label: '城市' },
  { value: 'estate', label: '庄园' },
  { value: 'building', label: '建筑' },
  { value: 'room', label: '房间' },
  { value: 'venue', label: '场所' },
];

interface MapToolbarProps {
  query: string;
  onQueryChange: (value: string) => void;
  scale: string;
  onScaleChange: (value: string) => void;
  visitedOnly: boolean;
  onVisitedOnlyChange: (value: boolean) => void;
  onResetLayout: () => void;
  canReset: boolean;
  onLocateCurrent: () => void;
  canLocate: boolean;
}

export function MapToolbar({
  query,
  onQueryChange,
  scale,
  onScaleChange,
  visitedOnly,
  onVisitedOnlyChange,
  onResetLayout,
  canReset,
  onLocateCurrent,
  canLocate,
}: MapToolbarProps) {
  return (
    <div className="panel flex flex-wrap items-center gap-3 p-3" aria-label="地图筛选">
      <div className="relative min-w-52 flex-1">
        <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-dim" />
        <Input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="搜索地点或别名"
          className="pl-9"
          aria-label="搜索地点或别名"
        />
      </div>
      <Select
        value={scale}
        onChange={(event) => onScaleChange(event.target.value)}
        className="w-32"
        aria-label="尺度筛选"
      >
        {scaleOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
      <label className="flex h-9.5 items-center gap-2 text-sm text-muted">
        <input
          type="checkbox"
          checked={visitedOnly}
          onChange={(event) => onVisitedOnlyChange(event.target.checked)}
          className="h-4 w-4 accent-[#c7a96b]"
        />
        仅已到访
      </label>
      <Button type="button" onClick={onResetLayout} disabled={!canReset}>
        <RefreshCw size={16} /> 重置自动布局
      </Button>
      {canLocate && (
        <Button type="button" onClick={onLocateCurrent}>
          <LocateFixed size={16} /> 回到当前位置
        </Button>
      )}
    </div>
  );
}
