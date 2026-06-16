"use client";

import { UserButton } from "@clerk/nextjs";
import PushoverPage from "./pushover-page";

export default function UserButtonWithNotifications() {
  return (
    <UserButton>
      <UserButton.UserProfilePage
        label="Notifications"
        url="notifications"
        labelIcon={<span style={{ fontSize: "14px" }}>&#128276;</span>}
      >
        <PushoverPage />
      </UserButton.UserProfilePage>
    </UserButton>
  );
}
