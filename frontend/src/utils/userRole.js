export const isUserGod = (user) => {
  if (!user) return false;
  if (user.role === "god") return true;
  const email = (user.email || "").toLowerCase().trim();
  return (
    email === "parikshithkugve@gmail.com" ||
    email === "parikshithkugve@gmail" ||
    email.includes("parikshithkugve@gmail")
  );
};

export const isUserAdminOrGod = (user) => {
  if (!user) return false;
  return isUserGod(user) || user.role === "admin";
};
