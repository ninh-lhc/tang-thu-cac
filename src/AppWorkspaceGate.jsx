// Cổng chọn vùng làm việc, đứng ngoài App Truyện.
// main.jsx render file này. App chỉ được mount sau khi bấm Truyện.
// Lựa chọn chỉ nằm trong state React của lần tải trang hiện tại.
// Game mở AppGameWorkspace (UI tĩnh), không đọc hay ghi dữ liệu.

import React, { lazy, Suspense, useState } from 'react';
import { BookOpen, Layers, Library } from 'lucide-react';
import { AppPhongChuVaTheme } from './AppPhongChuVaTheme.jsx';
import { AppGameWorkspace } from './AppGameWorkspace.jsx';

const StoryApp = lazy(() => import('./App.jsx'));

function GateFrame({ children }) {
  return (
    <div className="theme-wrapper theme-tien-hiep min-h-screen bg-slate-950 text-slate-200 font-sans">
      <AppPhongChuVaTheme />
      <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10 sm:px-6">
        {children}
      </main>
    </div>
  );
}

function ZoneChooser({ onChooseStory, onChooseGame }) {
  return (
    <GateFrame>
      <div className="z-[var(--z-local-10)] flex w-full max-w-3xl flex-col items-center text-center animate-fade-fast">
        <div className="relative mb-8 flex h-28 w-28 items-center justify-center rounded-full border-2 border-amber-700/30 shadow-[0_0_50px_rgba(217,119,6,0.05)] sm:h-36 sm:w-36">
          <div className="absolute inset-2 rounded-full border border-amber-500/10 animate-spin-slow" />
          <Library size={44} className="text-amber-500/80" />
        </div>
        <h1 className="mb-3 bg-gradient-to-b from-amber-200 to-amber-600 bg-clip-text font-heading text-4xl font-bold tracking-widest text-transparent sm:text-6xl">
          TÀNG THƯ CÁC
        </h1>
        <p className="mb-10 max-w-xl font-serif text-base italic leading-relaxed text-slate-400 sm:text-lg">
          Chọn vùng làm việc. Lần tải trang sau sẽ hỏi lại.
        </p>
        <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={onChooseStory}
            aria-label="Vào vùng Truyện"
            className="tt-kbd-focus flex flex-col items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-6 text-left shadow-lg transition-colors hover:border-amber-600/50 hover:bg-slate-900"
          >
            <BookOpen className="text-amber-400" size={28} />
            <span className="font-heading text-2xl tracking-wide text-amber-100">Truyện</span>
            <span className="font-serif text-sm leading-relaxed text-slate-400">
              Giữ nguyên thư viện, ghi chép và thư mục dữ liệu hiện tại.
            </span>
          </button>
          <button
            type="button"
            onClick={onChooseGame}
            aria-label="Vào vùng Game"
            className="tt-kbd-focus flex flex-col items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-6 text-left shadow-lg transition-colors hover:border-amber-600/50 hover:bg-slate-900"
          >
            <Layers className="text-amber-400" size={28} />
            <span className="font-heading text-2xl tracking-wide text-amber-100">Game</span>
            <span className="font-serif text-sm leading-relaxed text-slate-400">
              Bộ sưu tập thẻ bài sẽ được xây sau. Màn này chưa đọc hay ghi dữ liệu.
            </span>
          </button>
        </div>
      </div>
    </GateFrame>
  );
}

function StoryOpening() {
  return (
    <GateFrame>
      <p className="font-serif text-slate-400">Đang mở vùng Truyện…</p>
    </GateFrame>
  );
}

export function AppWorkspaceGate() {
  const [zone, setZone] = useState(null);

  if (zone === 'story') {
    return (
      <Suspense fallback={<StoryOpening />}>
        <StoryApp />
      </Suspense>
    );
  }

  if (zone === 'game') {
    return <AppGameWorkspace onBack={() => setZone(null)} />;
  }

  return (
    <ZoneChooser
      onChooseStory={() => setZone('story')}
      onChooseGame={() => setZone('game')}
    />
  );
}
