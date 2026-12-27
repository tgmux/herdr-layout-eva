// EVA notifications: chosen by the layout's root `"toast": "eva-toast"`.
// Herdr draws the 340×72 frame (rounded border, shadow); this fills it with a
// cut-corner level plate (警告 / 注意 / 完了 / 通報) and the title and body.
// Click runs the notification's action and closes it; × closes it without the action.
// The rule under the text drains over the time the toast has left.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, notify, checking } from "herdr";
import { C, mincho, MONO, cut, fill, blink, motion, unzoom } from "./eva.js";
import { look, loginCommand, repost, countsDown, shareLeft } from "./look.js";

const PLATE_W = 58,
  PLATE_H = 50,
  NOTCH = 9;

export default class Toast extends View {
  init() {
    this.bornAt = Date.now();
    this.lead = null; // the draining lead's starting width, once measured
    this.left = null; // ms to drain over, once draining
    if (checking()) return;
    const p = props() ?? {};
    const again = repost(p);
    if (!again) return;
    this.replaced = true;
    closeOverlay(p.overlay);
    notify(again);
  }

  // A purple rule with a level-colored lead. The lead drains to nothing as the
  // toast's time runs out; it stays a short stub when nothing counts down.
  rule(p, l) {
    const lead = C[l.plate === "purple" ? "white" : l.plate];
    const track = div()
      .id("toast-rule")
      .relative()
      .w_full()
      .h(2)
      .bg(C.purple + "99");
    const bar = div().absolute().top(0).left(0).h(2).bg(lead);
    if (!motion() || !countsDown(p.timeout)) return track.child(bar.w(22));
    return track
      .on_size_change((size, cx) => {
        if (this.lead !== null) return;
        // First painted late when the window was hidden: start from what's left.
        const share = () => shareLeft(p.timeout, Date.now() - this.bornAt);
        this.lead = unzoom(size.width) * share();
        cx.notify();
        // Drawn still first, so the transition has a width to start from.
        cx.spawn(async (cx) => {
          await cx.sleep(16);
          this.left = p.timeout * share();
          cx.notify();
        });
      })
      .when(this.lead !== null, (el) =>
        el.child(
          bar
            .id("toast-countdown")
            .w(this.left === null ? this.lead : 0)
            .transition("width", {
              duration: this.left ?? p.timeout,
              easing: "linear",
            }),
        ),
      );
  }

  plate(p, l) {
    const shape = cut(PLATE_W, PLATE_H, { tl: NOTCH, br: NOTCH });
    const el = v_flex()
      .relative()
      .w(PLATE_W)
      .h(PLATE_H)
      .flex_none()
      .items_center()
      .justify_center()
      .gap(3)
      .child(fill(shape, C[l.plate]))
      .child(
        div()
          .font_family(mincho())
          .font_weight(700)
          .text_size(19)
          .line_height(1)
          .text_color(C[l.ink])
          .child(l.kanji),
      )
      .child(
        div()
          .font_family(MONO)
          .font_weight(700)
          .text_size(7)
          .line_height(1)
          .text_color(C[l.ink])
          .child(l.word),
      );
    return l.blink ? blink(`toast-plate-${p.overlay}`, el) : el;
  }

  render() {
    if (this.replaced) return div().size_full().bg(C.deep);
    const p = props() ?? {};
    const l = look(p.level);
    const login = loginCommand(p.body);
    const title = login
      ? `${login.machine} needs a login: run`
      : (p.title ?? "");
    return h_flex()
      .id("eva-toast")
      .size_full()
      .px(10)
      .gap(12)
      .items_center()
      .bg(C.deep)
      .cursor_pointer()
      .hover((s) => s.bg(C.slab))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(this.plate(p, l))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(4)
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .min_w(0)
              .when(Boolean(p.icon), (el) =>
                el.child(image(p.icon).w(14).h(14).flex_none()),
              )
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .font_family(MONO)
                  .font_weight(700)
                  .text_size(12)
                  .text_color(C.text)
                  .child(title.toUpperCase()),
              ),
          )
          .when(!login && Boolean(p.body), (el) =>
            el.child(
              div()
                .truncate()
                .font_family(MONO)
                .text_size(11)
                .text_color(C.muted)
                .child(p.body ?? ""),
            ),
          )
          .when(Boolean(login), (el) =>
            el.child(
              h_flex()
                .gap(8)
                .items_center()
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .truncate()
                    .tooltip(login.command)
                    .font_family(MONO)
                    .text_size(11)
                    .text_color(C.muted)
                    .child(login.command),
                )
                .child(
                  div()
                    .id("toast-login-copy")
                    .flex_none()
                    .px(6)
                    .py(2)
                    .border(1)
                    .border_color(C.purple)
                    .font_family(MONO)
                    .font_weight(700)
                    .text_size(10)
                    .text_color(C.white)
                    .hover((s) => s.bg(C.purple))
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      cx.write_to_clipboard(login.command);
                      this.copied = true;
                      cx.notify();
                    })
                    .child(this.copied ? "COPIED" : "COPY"),
                ),
            ),
          )
          .child(this.rule(p, l)),
      )
      .child(
        div()
          .id("toast-close")
          .flex_none()
          .self_start()
          .mt(4)
          .px(4)
          .font_family(MONO)
          .text_size(14)
          .line_height(1)
          .text_color(C.muted)
          .hover((s) => s.text_color(C.white))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            closeOverlay(p.overlay);
          })
          .child("×"),
      );
  }
}
