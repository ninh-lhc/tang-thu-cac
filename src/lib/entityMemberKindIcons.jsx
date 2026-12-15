/**
 * Icon lucide theo member.kind — dùng chung panel thẻ con và modal quick-view.
 * Chỉ export component để react-refresh không kêu file trộn hàm.
 */

import React from 'react';
import { Building2, Folder, Gem, Tag, UserRound, ScrollText, Castle, Zap, CalendarDays, MapPin, PawPrint, Package, Sparkles, Layers, Scale } from 'lucide-react';
import { normalizeMemberKind } from './entityMemberKind.js';

const icons = {
  asset: Gem, org: Building2, folder: Folder, other: Tag, quest: ScrollText,
  dungeon: Castle, trial: Zap, event: CalendarDays, place: MapPin, creature: PawPrint,
  item: Package, skill: Sparkles, realm: Layers, rule: Scale,
};

export function MemberKindIcon({ kind, size = 10, className }) {
  const Icon = icons[normalizeMemberKind(kind)] || UserRound;
  return <Icon size={size} className={className} />;
}
