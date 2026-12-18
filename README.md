<p align="center"><img src=".claude-plugin/icon.png" alt="bar logo" width="112"></p>

<h1 align="center">bar</h1>

<p align="center">Context, usage limits and prompt cache for Claude Code, right next to the message box.<br>Works in the terminal and in the Code tab of Claude Desktop.</p>

https://github.com/user-attachments/assets/ddaa9951-7a72-44ec-8af8-e3dd71606541

| Meter | Shows |
| --- | --- |
| Ctx | how much of the context window is used |
| 5h | your 5-hour usage limit |
| Wk | your weekly usage limit |
| Cache | time left before the prompt cache expires |

The usage meters turn yellow at 70% and red at 90%.

## Install

In Claude Code:

```
/plugin install bar --marketplace olob0/bar
```

From a shell:

```
claude plugin install bar --marketplace olob0/bar
```

In Claude Desktop, click **+** next to the message box, then **Plugins**, **Add marketplace**, enter `olob0/bar` and click **Add plugin**.

## Use

- Hover a meter to see free tokens, when a limit resets, or the cache hit rate.
- Click a meter, or run `/bar`, to open the usage card.
- Click `⤢` to switch between Minimal, Compact and Full. Minimal shows only the meter that needs attention most.

## Settings

Open the usage card and click the settings icon. Settings apply to every session.

| Option | Values |
| --- | --- |
| Size | Minimal, Compact, Full |
| Position | Above the prompt, Below the prompt, In the corner |
| Alignment | Left, Center, Right, Spread out |
| Colors | Vivid, Quiet |
| Language | Automatic, English, 中文, हिन्दी, Español, العربية, Français, বাংলা, Português, Русский, Bahasa Indonesia |
| Show | each meter and the alerts, one by one |

Automatic uses Claude Code's `language` setting, or your system language if that is empty.

**Below the prompt** puts the bar on its own line. The terminal doesn't send clicks to that line, so use `/bar` there.

**In the corner** turns the bar into a small chip above the message box. In the terminal it always sits on the right and needs fullscreen mode.

Alerts show once when context passes 80%, when a limit passes 90%, and shortly before a large cache expires.

## Notes

- The 5-hour and weekly limits exist only on Claude subscriptions. With an API key, those meters are hidden.
- Context and cache show `—` until the first reply of a session.
- bar makes no network requests.

## Contributing

1. Fork the repo and create a branch.
2. Load your copy and run the checks:

   ```
   claude --plugin-dir .
   claude plugin test .
   claude plugin validate .
   ```

3. Open a pull request that says what changed and why.

The code lives in `hooks/`. `register.tsx` wires everything up, `meters.ts` does the math, `draw.ts` draws the icons and bars, and `settings.ts` and `words.ts` hold the options and translations. Translations were not written by native speakers, so fixes are welcome.

## Credits

Made by [olob0](https://github.com/olob0). Based on [prompt-cache-control](https://github.com/davila7/claude-code-templates) by davila7.

bar is an independent project and is not affiliated with Anthropic.

## License

[MIT](LICENSE)
