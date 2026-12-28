function normalizeAlphaNum(str: string): string {
  return (str || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

export function findSimilarCompanies(
  typedName: string,
  typedCode: string,
  knownCompanies: { companyCode: string; companyName: string }[]
): { companyCode: string; companyName: string; exactMatch: boolean }[] {
  const cleanTypedCode = normalizeAlphaNum(typedCode || typedName);
  const cleanTypedName = normalizeAlphaNum(typedName);
  if (cleanTypedCode.length < 3) return [];

  const matches: { companyCode: string; companyName: string; exactMatch: boolean }[] = [];
  const seen = new Set<string>();

  for (const item of knownCompanies) {
    if (seen.has(item.companyCode)) continue;
    const itemCodeClean = normalizeAlphaNum(item.companyCode);
    const itemNameClean = normalizeAlphaNum(item.companyName);

    if (item.companyCode.toUpperCase() === typedCode.trim().toUpperCase()) {
      matches.push({ ...item, exactMatch: true });
      seen.add(item.companyCode);
      continue;
    }

    const codeDist = editDistance(cleanTypedCode, itemCodeClean);
    const nameDist =
      cleanTypedName.length >= 3 && itemNameClean.length >= 3
        ? editDistance(cleanTypedName, itemNameClean)
        : 99;

    const isSubstring =
      (cleanTypedCode.length >= 4 &&
        (itemCodeClean.includes(cleanTypedCode) || cleanTypedCode.includes(itemCodeClean))) ||
      (cleanTypedName.length >= 4 &&
        (itemNameClean.includes(cleanTypedName) || cleanTypedName.includes(itemNameClean)));

    if (codeDist <= 2 || nameDist <= 2 || isSubstring) {
      matches.push({ ...item, exactMatch: false });
      seen.add(item.companyCode);
    }
  }

  return matches;
}
