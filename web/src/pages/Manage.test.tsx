import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { Manage } from "./Manage";
import { api } from "../api";

afterEach(() => {
  vi.restoreAllMocks();
});

const videos = [{ id: "v1", label: "viscosity_1", original_filename: "IMG.mov", size_bytes: 1_500_000_000, content_type: "video/quicktime", uploaded_at: "2026-07-16T00:00:00.000Z", sha256: "s" }];

test("renders usage meter and a row; delete calls api after confirm", async () => {
  vi.spyOn(api, "listVideos").mockResolvedValue({ videos } as any);
  vi.spyOn(api, "usage").mockResolvedValue({ total_bytes: 1_500_000_000, count: 1 } as any);
  const del = vi.spyOn(api, "deleteVideo").mockResolvedValue({ ok: true } as any);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Manage />);
  expect(await screen.findByText(/viscosity_1/)).toBeInTheDocument();
  // Usage meter text is split across a <strong> and plain text nodes, so
  // Testing Library's default per-node getByText can't match the combined
  // string directly; use the element-textContent matcher it recommends for
  // "text broken up by multiple elements".
  expect(
    screen.getByText((_content, element) => {
      if (!element) return false;
      const hasText = (node: Element) => /1\.5 GB across 1 video/i.test(node.textContent ?? "");
      return hasText(element) && Array.from(element.children).every((child) => !hasText(child));
    })
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /delete/i }));
  await waitFor(() => expect(del).toHaveBeenCalledWith("v1"));
});

test("delete cancel: declining the confirm dialog does not call api.deleteVideo", async () => {
  vi.spyOn(api, "listVideos").mockResolvedValue({ videos } as any);
  vi.spyOn(api, "usage").mockResolvedValue({ total_bytes: 1_500_000_000, count: 1 } as any);
  const del = vi.spyOn(api, "deleteVideo").mockResolvedValue({ ok: true } as any);
  vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<Manage />);
  expect(await screen.findByText(/viscosity_1/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /delete/i }));
  expect(del).not.toHaveBeenCalled();
});

test("delete error: a rejected api.deleteVideo renders an error message", async () => {
  vi.spyOn(api, "listVideos").mockResolvedValue({ videos } as any);
  vi.spyOn(api, "usage").mockResolvedValue({ total_bytes: 1_500_000_000, count: 1 } as any);
  vi.spyOn(api, "deleteVideo").mockRejectedValue(new Error("Delete failed."));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Manage />);
  expect(await screen.findByText(/viscosity_1/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /delete/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/delete failed/i);
});
