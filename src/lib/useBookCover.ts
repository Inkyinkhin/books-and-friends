import { useEffect, useState } from 'react'
import {
  bookCoverFor,
  bookCoverKey,
  bookCoverLookup,
  type BookCover,
} from './bookCovers'

export function useBookCover(title: string, author: string) {
  const verified = bookCoverFor(title, author)
  const key = bookCoverKey(title, author)
  const [resolved, setResolved] = useState<{
    key: string
    cover: BookCover | null
  } | null>(null)
  useEffect(() => {
    if (bookCoverFor(title, author)) return
    let active = true
    void bookCoverLookup.lookup(title, author).then((cover) => {
      if (active) setResolved({ key, cover })
    })
    return () => {
      active = false
    }
  }, [key, title, author])
  return verified ?? (resolved?.key === key ? resolved.cover : null)
}
