import { useEffect, useState } from 'react'
import {
  parseWorkspace,
  seedWorkspace,
  STORAGE_KEY,
  type ReadingSession,
  type Workspace,
} from './model'

function load(): { workspace: Workspace; warning: string } {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return {
      workspace: saved ? parseWorkspace(saved) : seedWorkspace(),
      warning: '',
    }
  } catch {
    return {
      workspace: seedWorkspace(),
      warning:
        'Your saved preview was unavailable. A fresh reading room has been opened.',
    }
  }
}

export function useWorkspace() {
  const [initial] = useState(load)
  const [workspace, setWorkspace] = useState(initial.workspace)
  const [storageWarning, setStorageWarning] = useState(initial.warning)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace))
    } catch {
      setStorageWarning(
        'Device storage is unavailable. Changes will last only while this page stays open.',
      )
    }
  }, [workspace])
  function update(
    id: string,
    mutate: (session: ReadingSession) => ReadingSession,
  ) {
    const existing = workspace.sessions.find((session) => session.id === id)
    if (!existing) throw new Error('This reading session is unavailable.')
    const updated = mutate(existing)
    setWorkspace((current) => ({
      ...current,
      sessions: current.sessions.map((session) =>
        session.id === id ? updated : session,
      ),
    }))
  }
  function add(session: ReadingSession) {
    setWorkspace((current) => ({
      ...current,
      sessions: [session, ...current.sessions],
    }))
  }
  return { sessions: workspace.sessions, update, add, storageWarning }
}
