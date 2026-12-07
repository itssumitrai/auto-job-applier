import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type FieldDef, FieldForm, fromFormValues, toFormValues } from "../components/field-form.tsx";
import { formatAnswer } from "../pages/answers.tsx";
import { ApiError, errorMessage } from "./api.ts";
import { invalidateForEntity } from "./queries.ts";

afterEach(cleanup);

const fields: FieldDef[] = [
  { name: "title", label: "Title", type: "text", required: true },
  { name: "years", label: "Years", type: "number" },
  { name: "highlights", label: "Highlights", type: "lines" },
  { name: "isCurrent", label: "Current", type: "checkbox" },
];

describe("field form conversions", () => {
  it("round-trips values, turning blanks into null and lines into arrays", () => {
    const form = toFormValues(fields, { title: "Engineer", years: null, highlights: ["a", "b"], isCurrent: true });
    expect(form).toEqual({ title: "Engineer", years: "", highlights: "a\nb", isCurrent: true });
    expect(fromFormValues(fields, { ...form, years: "3", highlights: " a \n\n b " })).toEqual({
      title: "Engineer",
      years: 3,
      highlights: ["a", "b"],
      isCurrent: true,
    });
  });

  it("submits converted values", () => {
    const onSubmit = vi.fn();
    render(<FieldForm fields={fields} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByRole("textbox", { name: /title/i }), { target: { value: "Dev" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledWith({ title: "Dev", years: null, highlights: [], isCurrent: false });
  });
});

describe("errorMessage", () => {
  it("lists validation issues with their paths", () => {
    const error = new ApiError(400, "validation_failed", "Invalid input", [
      { path: ["email"], message: "Invalid email" },
    ]);
    expect(errorMessage(error)).toBe("email: Invalid email");
    expect(errorMessage(new Error("boom"))).toBe("boom");
  });
});

describe("formatAnswer", () => {
  it("formats booleans and lists", () => {
    expect(formatAnswer(true)).toBe("Yes");
    expect(formatAnswer(["a", "b"])).toBe("a, b");
  });
});

describe("invalidateForEntity", () => {
  it("maps server entities to query keys", () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    invalidateForEntity(client, "answer");
    invalidateForEntity(client, "experience");
    expect(spy).toHaveBeenNthCalledWith(1, { queryKey: ["answers"] });
    expect(spy).toHaveBeenNthCalledWith(2, { queryKey: ["items", "experience"] });
  });
});
