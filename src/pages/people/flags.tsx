/** Small badges for a person who is deceased or asked for no communication. Renders nothing otherwise. */
export function PersonFlags({ person }: { person: { deceased?: boolean | null; no_communication?: boolean | null } }) {
  if (!person.deceased && !person.no_communication) return null
  return (
    <span className="person-flags">
      {person.deceased && (
        <span className="flag-chip flag-deceased" title="Deceased. No emails go to them.">Deceased</span>
      )}
      {person.no_communication && (
        <span className="flag-chip flag-nocomm" title="Asked not to be contacted. No emails go to them.">No communication</span>
      )}
    </span>
  )
}
