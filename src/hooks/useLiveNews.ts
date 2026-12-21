import { useCallback, useEffect, useState } from 'react';
import type { LiveNewsSnapshot } from '../types';

const AUTO_REFRESH_MS = 5 * 60 * 1000;

export function useLiveNews() {
  const [news, setNews] = useState<LiveNewsSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchNews = useCallback(async (force = false) => {
    setIsLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/news/live${force ? '?force=1' : ''}`, {
        cache: 'no-store',
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(errBody.error || `Lỗi máy chủ (${resp.status})`);
      }
      const data = (await resp.json()) as LiveNewsSnapshot;
      setNews(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không thể tải tin tức trực tuyến lúc này.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchNews(false);
    const interval = setInterval(() => {
      void fetchNews(false);
    }, AUTO_REFRESH_MS);
    return () => clearInterval(interval);
  }, [fetchNews]);

  const fetchedAtLabel = news?.fetchedAt
    ? new Date(news.fetchedAt).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return {
    news,
    isLoading,
    error,
    fetchedAtLabel,
    refreshNews: fetchNews,
  };
}
