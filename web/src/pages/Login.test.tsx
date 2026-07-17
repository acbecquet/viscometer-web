import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { Login } from "./Login";
import { api } from "../api";

test("submits credentials and calls onSignedIn on success", async () => {
  vi.spyOn(api, "login").mockResolvedValue({ ok: true } as any);
  const onSignedIn = vi.fn();
  render(<Login onSignedIn={onSignedIn} />);
  await userEvent.type(screen.getByLabelText(/username/i), "SDR");
  await userEvent.type(screen.getByLabelText(/password/i), "pw");
  await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
  expect(api.login).toHaveBeenCalledWith("SDR", "pw");
  expect(onSignedIn).toHaveBeenCalled();
});

test("shows an error on bad credentials", async () => {
  vi.spyOn(api, "login").mockRejectedValue(new Error("Incorrect username or password."));
  render(<Login onSignedIn={vi.fn()} />);
  await userEvent.type(screen.getByLabelText(/username/i), "SDR");
  await userEvent.type(screen.getByLabelText(/password/i), "bad");
  await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
  expect(await screen.findByText(/incorrect username or password/i)).toBeInTheDocument();
});
