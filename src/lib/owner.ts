const rawFullName = (process.env.NEXT_PUBLIC_FULL_NAME ?? "").trim();

export const ownerFullName = rawFullName || "Portfolio";

export const ownerFirstName = rawFullName
  ? rawFullName.split(/\s+/)[0]
  : "Portfolio";

export const brandName = rawFullName
  ? `${ownerFirstName} Portfolio`
  : "Portfolio";
