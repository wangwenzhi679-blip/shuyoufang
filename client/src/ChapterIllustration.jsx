import { requestJson, requestBlob } from './api-client.mjs';
import React, { useEffect, useState } from 'react';
const illustrationPath = (courseId, chapterId) =>
  `courses/${courseId}/chapters/${chapterId}/illustration`;

export function startChapterIllustration(token, courseId, chapterId, signal) {
  return requestJson(illustrationPath(courseId, chapterId), {
    token,
    method: 'POST',
    signal,
    errorMessage: '配图暂不可用',
  });
}

const FALLBACK_MOTIFS = [
  { key: 'mountain', tag: '卷壹' },
  { key: 'compass', tag: '研习' },
  { key: 'scroll', tag: '手卷' },
];

function FallbackMotifSvg({ motif }) {
  if (motif === 'mountain') {
    return (
      <svg viewBox="0 0 48 30" fill="none">
        <path d="M2 27L15 11L26 22L37 8L46 27Z" fill="currentColor" opacity="0.14" />
        <path
          d="M2 27L15 11L26 22L37 8L46 27"
          stroke="currentColor"
          strokeWidth="1.15"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.78"
        />
        <circle cx="38" cy="6.5" r="1.9" fill="currentColor" opacity="0.28" />
      </svg>
    );
  }
  if (motif === 'compass') {
    return (
      <svg viewBox="0 0 48 30" fill="none">
        <circle cx="24" cy="15" r="10" stroke="currentColor" strokeWidth="1.1" opacity="0.68" />
        <polygon
          points="24,6.5 16,21.5 32,21.5"
          stroke="currentColor"
          strokeWidth="1.05"
          fill="currentColor"
          fillOpacity="0.11"
          opacity="0.78"
        />
        <circle cx="24" cy="15" r="1.3" fill="currentColor" opacity="0.7" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 30" fill="none">
      <path
        d="M24 8.5C18 4.8 11 4.8 6.5 7v17.5c6-1.8 11.8-1.3 17.5 1.4 5.7-2.7 11.5-3.2 17.5-1.4V7C37 4.8 30 4.8 24 8.5Z"
        stroke="currentColor"
        strokeWidth="1.15"
        fill="currentColor"
        fillOpacity="0.1"
        opacity="0.78"
      />
      <path
        d="M24 8.5v17.4M11.5 12.8l7.5 1.2M11.5 18l7.5 1.2M29 14l7.5-1.2M29 19.2l7.5-1.2"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
        opacity="0.65"
      />
    </svg>
  );
}

export default function ChapterIllustration({ token, courseId, chapterId }) {
  const [image, setImage] = useState(''),
    [status, setStatus] = useState('loading');
  useEffect(() => {
    if (!courseId || !chapterId) return;
    const controller = new AbortController();
    let pollTimer,
      imageUrl,
      pollCount = 0,
      isChecking = false,
      imageRevision,
      refreshQueued = false;
    setImage('');
    setStatus('loading');
    async function loadImage(revision) {
      if (imageUrl && revision === imageRevision) return;
      const blob = await requestBlob(
        illustrationPath(courseId, chapterId) + `?v=${revision || ''}`,
        { token, signal: controller.signal, errorMessage: '图片未就绪' },
      );
      if (controller.signal.aborted) return;

      const previousImage = imageUrl;
      imageUrl = URL.createObjectURL(blob);
      imageRevision = revision;
      setImage(imageUrl);
      if (previousImage) URL.revokeObjectURL(previousImage);
    }

    function schedulePoll(state) {
      const attemptsExhausted = state.status === 'failed' && state.attempts >= 3;
      const retryable =
        ['queued', 'running', 'failed'].includes(state.status) && !attemptsExhausted;
      if (retryable && pollCount++ < 60) {
        pollTimer = setTimeout(check, state.status === 'failed' ? 30000 : 8000);
      } else if (['queued', 'running'].includes(state.status)) {
        setStatus('delayed');
      }
    }

    async function check() {
      if (isChecking || controller.signal.aborted) return;
      isChecking = true;
      try {
        const state = await startChapterIllustration(token, courseId, chapterId, controller.signal);
        if (controller.signal.aborted) return;
        setStatus(state.status);
        if (state.status === 'done') await loadImage(state.revision);
        else schedulePoll(state);
      } catch {
        if (!controller.signal.aborted) setStatus('failed');
      } finally {
        isChecking = false;
        if (refreshQueued && !controller.signal.aborted) {
          refreshQueued = false;
          clearTimeout(pollTimer);
          pollTimer = setTimeout(check, 0);
        }
      }
    }
    const refresh = () => {
      if (!document.hidden) {
        clearTimeout(pollTimer);
        if (isChecking) refreshQueued = true;
        else check();
      }
    };
    const changed = (e) => {
      if (Number(e.detail?.chapterId) === Number(chapterId)) refresh();
    };
    window.addEventListener('chapter-illustration-changed', changed);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    check();
    return () => {
      controller.abort();
      clearTimeout(pollTimer);
      window.removeEventListener('chapter-illustration-changed', changed);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [token, courseId, chapterId]);
  const pending = ['loading', 'running', 'queued'].includes(status);
  const toneIndex =
    Math.abs((Number(courseId) || 0) + (Number(chapterId) || 0)) % FALLBACK_MOTIFS.length;
  const motif = FALLBACK_MOTIFS[toneIndex];
  return (
    <span
      className={`reference-thumb chapter-illustration ${
        image ? 'has-image' : `is-motif is-tone-${toneIndex}${pending ? ' is-pending' : ''}`
      }`}
      aria-hidden="true"
      title={image ? '章节内容配图' : pending ? '正在生成章节配图' : '章节意境缩略图'}
    >
      {image ? (
        <img
          src={image}
          alt=""
          onError={() => {
            setImage('');
            setStatus('failed');
          }}
        />
      ) : (
        <>
          <FallbackMotifSvg motif={motif.key} />
          <small>{pending ? '绘制中' : motif.tag}</small>
        </>
      )}
    </span>
  );
}
