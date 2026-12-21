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
        <path d="M2 28L15 10L26 22L37 7L46 28Z" fill="currentColor" opacity="0.24" />
        <path
          d="M2 28L15 10L26 22L37 7L46 28"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="38" cy="6" r="2.2" fill="currentColor" opacity="0.38" />
      </svg>
    );
  }
  if (motif === 'compass') {
    return (
      <svg viewBox="0 0 48 30" fill="none">
        <circle cx="24" cy="15" r="10.5" stroke="currentColor" strokeWidth="1.2" opacity="0.85" />
        <polygon
          points="24,6 15.5,22 32.5,22"
          stroke="currentColor"
          strokeWidth="1.15"
          fill="currentColor"
          fillOpacity="0.18"
        />
        <circle cx="24" cy="15" r="1.6" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 30" fill="none">
      <path
        d="M24 8C18 4 11 4 6 6.5v18.5c6-2 12-1.5 18 1.5 6-3 12-3.5 18-1.5V6.5C37 4 30 4 24 8Z"
        stroke="currentColor"
        strokeWidth="1.3"
        fill="currentColor"
        fillOpacity="0.14"
      />
      <path
        d="M24 8v18.5M11 12.5l8 1.4M11 18l8 1.4M29 13.9l8-1.4M29 19.4l8-1.4"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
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
      title={
        image
          ? '章节内容配图'
          : pending
            ? '正在生成章节配图'
            : status === 'unconfigured'
              ? '章节意境缩略图'
              : '章节意境缩略图'
      }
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
