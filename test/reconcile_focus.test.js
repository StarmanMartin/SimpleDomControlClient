/**
 * @jest-environment jsdom
 */

import {app} from "../src/index.js";
import {reconcile} from "../src/simpleDomControl/sdc_view.js";
import $ from "jquery";

window.$ = $;

// Regression: reconcile() moved kept nodes that were already in place, so a
// focused textarea lost its focus on every update of a list. Deleting the first
// row or swapping rows also gave a wrong result.
const row = (n, label = n) => `<div class="row"><p>${label}</p>
  <div><label>L</label><textarea name="t${n}">${n}</textarea></div></div>`;
const sameNameRow = (n) =>
    `<div class="row"><p>${n}</p><textarea name="text">${n}</textarea></div>`;
const list = (rows) => `<div class="container-fluid">\n${rows.join("\n")}\n</div>`;
const normalize = (html) => html.replace(/\s+/g, " ");

describe("reconcile keeps the focused textarea", () => {
    beforeAll(() => {
        app.updateJquery();
    });

    // mayMove: the update needs (or may use) a move, so focus is restored.
    test.each([
        ["identical", [row(1), row(2)], [row(1), row(2)], false],
        ["label changed", [row(1), row(2)], [row(1), row(2, "new")], false],
        ["row appended", [row(1), row(2)], [row(1), row(2), row(3)], false],
        ["row prepended", [row(1), row(2)], [row(0), row(1), row(2)], true],
        ["earlier row deleted", [row(1), row(2)], [row(2)], false],
        ["rows swapped", [row(1), row(2)], [row(2), row(1)], true],
        ["same name, text changed", [sameNameRow(1), sameNameRow(2)], [sameNameRow(1), sameNameRow(9)], false],
        ["same name, row prepended", [sameNameRow(1), sameNameRow(2)], [sameNameRow(0), sameNameRow(1), sameNameRow(2)], false],
    ])("%s", (_, oldRows, newRows, mayMove) => {
        document.body.innerHTML = `<div id="root">${list(oldRows)}</div>`;
        const textarea = $("#root textarea").last()[0];
        textarea.focus();
        textarea.value = "typed";
        textarea.setSelectionRange(2, 3);
        const observer = new MutationObserver(() => {});
        observer.observe(document.body, {childList: true, subtree: true});

        reconcile($(list(newRows)), $("#root").children().first());

        const wasMoved = observer.takeRecords()
            .flatMap((record) => [...record.removedNodes])
            .some((node) => node.contains(textarea));
        observer.disconnect();
        expect(normalize($("#root").html())).toBe(normalize(list(newRows)));
        expect(document.activeElement).toBe(textarea);
        expect(textarea.value).toBe("typed");
        expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([2, 3]);
        if (!mayMove) {
            expect(wasMoved).toBe(false);
        }
    });

    test("does not take focus from an element outside the list", () => {
        document.body.innerHTML = `<input id="outside"><div id="root">${list([row(1), row(2)])}</div>`;
        $("#outside")[0].focus();

        reconcile($(list([row(2), row(1)])), $("#root").children().first());

        expect(document.activeElement.id).toBe("outside");
    });
});
