import { Check } from 'lucide-react'
import { EMOJI } from '../lib/model'
import type { CommentReactionCounts, ReactionEmoji } from '../lib/reactions'

export default function CommentReactions({
  counts,
  disabled,
  saving,
  onSelect,
}: {
  counts: CommentReactionCounts
  disabled: boolean
  saving: boolean
  onSelect: (emoji: ReactionEmoji) => void
}) {
  return (
    <div
      className="reaction-row saved-reaction-row"
      role="group"
      aria-label="Comment reactions"
      aria-busy={saving}
    >
      {EMOJI.map(({ value, label }) => {
        const reaction = counts[value] ?? { count: 0, selected: false }
        return (
          <button
            type="button"
            key={value}
            className={`reaction ${reaction.selected ? 'reacted' : ''}`}
            disabled={disabled}
            aria-label={`${label}: ${reaction.count} ${reaction.count === 1 ? 'reaction' : 'reactions'}`}
            aria-pressed={reaction.selected}
            title={
              reaction.selected
                ? `Remove your ${label} reaction`
                : `Add ${label} reaction`
            }
            onClick={() => onSelect(value)}
          >
            <span aria-hidden="true">{value}</span>
            <span>{reaction.count}</span>
            {reaction.selected && <Check size={11} aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}
