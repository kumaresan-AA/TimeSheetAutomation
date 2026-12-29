export function newestFirst(rows) {
  return [...rows].sort(
    (a, b) =>
      (b.created_at || "").localeCompare(a.created_at || "") || b.id - a.id,
  );
}

export function findActiveMaster(items, name) {
  const needle = String(name || "")
    .trim()
    .toLowerCase();
  if (!needle) return null;
  return (
    items.find(
      (item) =>
        item.active &&
        [item.name, item.code].some(
          (value) =>
            String(value || "")
              .trim()
              .toLowerCase() === needle,
        ),
    ) || null
  );
}

export function inferImportMode({
  explicitMode,
  fund,
  ambiguousFund,
  group,
  hasFundReference,
}) {
  if (explicitMode) return explicitMode;
  if (fund || ambiguousFund) return "FUND";
  if (group) return "ALLOCATION_GROUP";
  return hasFundReference ? "FUND" : "";
}

export function matchImportFund(funds, code, name) {
  const normalize = (value) =>
    String(value || "")
      .trim()
      .toLowerCase();
  const codeValue = normalize(code);
  const nameValue = normalize(name);
  const active = funds.filter((fund) => fund.active);
  const codeMatches = codeValue
    ? active.filter((fund) => normalize(fund.code) === codeValue)
    : [];
  const nameMatches = nameValue
    ? active.filter((fund) => normalize(fund.name) === nameValue)
    : [];
  if (codeMatches.length === 1)
    return { fund: codeMatches[0], ambiguous: false };
  if (codeMatches.length > 1) {
    const matches = codeMatches.filter(
      (fund) => normalize(fund.name) === nameValue,
    );
    return {
      fund: matches.length === 1 ? matches[0] : null,
      ambiguous: matches.length !== 1,
    };
  }
  return {
    fund: nameMatches.length === 1 ? nameMatches[0] : null,
    ambiguous: nameMatches.length > 1,
  };
}
