import type { User } from "../types";

interface Props {
  user: Pick<User, "username" | "displayName" | "avatarColor" | "avatarImage" | "avatarEmoji">;
  size?: number;
}

/** Round user avatar: uploaded picture, else emoji, else initial on the user's colour. */
export default function Avatar({ user, size = 30 }: Props) {
  const initial = (user.displayName?.[0] ?? user.username[0] ?? "?").toUpperCase();

  return (
    <div
      aria-hidden="true"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "50%",
        // backgroundColor, not the `background` shorthand: React removing or changing the
        // shorthand also resets background-image, which hid the picture behind the colour
        backgroundColor: user.avatarColor,
        backgroundImage: user.avatarImage ? `url(${user.avatarImage})` : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: `${Math.round(size * (user.avatarEmoji ? 0.5 : 0.43))}px`,
        fontWeight: 700,
        color: "#0d0d0f",
        flexShrink: 0,
      }}
    >
      {!user.avatarImage && (user.avatarEmoji || initial)}
    </div>
  );
}
