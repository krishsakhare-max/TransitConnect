import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AuthScreen from "./AuthScreen.jsx";

describe("AuthScreen", () => {
  it("toggles between sign in and create account and shows password hint", () => {
    render(
      <AuthScreen
        onLogin={vi.fn()}
        onRegister={vi.fn()}
        sessionNotice=""
        themeMode="dark"
        onSetTheme={vi.fn()}
      />,
    );

    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Create account" }));

    expect(screen.getByRole("heading", { name: "Create account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByText("At least 8 characters.")).toBeInTheDocument();
  });

  it("shows inline server error message when login fails", async () => {
    const onLogin = vi.fn().mockRejectedValue(new Error("Incorrect email or password."));

    render(
      <AuthScreen
        onLogin={onLogin}
        onRegister={vi.fn()}
        sessionNotice=""
        themeMode="dark"
        onSetTheme={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "asha@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrongpass" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dashboard" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Incorrect email or password.");
    });
  });
});
