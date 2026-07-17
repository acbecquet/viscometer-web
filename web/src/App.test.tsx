import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { App } from "./App";
import { api } from "./api";

test("falls back to Login when api.me() rejects (network error)", async () => {
  vi.spyOn(api, "me").mockRejectedValue(new Error("network error"));
  render(<App />);
  expect(await screen.findByLabelText(/username/i)).toBeInTheDocument();
});

test("renders Login when api.me() resolves false", async () => {
  vi.spyOn(api, "me").mockResolvedValue(false);
  render(<App />);
  expect(await screen.findByLabelText(/username/i)).toBeInTheDocument();
});

test("renders the authenticated shell when api.me() resolves true", async () => {
  vi.spyOn(api, "me").mockResolvedValue(true);
  render(<App />);
  expect(await screen.findByRole("link", { name: /upload/i })).toBeInTheDocument();
});
