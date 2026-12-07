use pulldown_cmark::{Options, Parser};
use serde::Serialize;
use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, Serialize)]
struct Chapter {
    number: usize,
    title: String,
    file_name: String,
    part: String,
    reading_minutes: usize,
}

fn title_from_markdown(markdown: &str) -> String {
    markdown
        .lines()
        .filter_map(|line| line.strip_prefix("# "))
        .map(str::trim)
        .find(|title| !title.starts_with("Chapter "))
        .unwrap_or("Untitled")
        .to_string()
}

fn chapter_number(file_name: &OsStr) -> Option<usize> {
    let stem = file_name.to_str()?;
    stem.split('-').next()?.parse().ok()
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn markdown_to_html(markdown: &str) -> String {
    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_TASKLISTS);

    let mut html = String::new();
    pulldown_cmark::html::push_html(&mut html, Parser::new_ext(markdown, options));
    html
}

fn site_css() -> &'static str {
    include_str!("../assets/styles.css")
}
fn site_js() -> &'static str {
    include_str!("../assets/app.js")
}

fn part_for_number(number: usize) -> &'static str {
    match number {
        0 => "Welcome",
        1..=7 => "Part I — Foundations",
        8..=12 => "Part II — Creational",
        13..=19 => "Part III — Structural",
        20..=30 => "Part IV — Behavioral",
        31..=43 => "Part V — Modern",
        44..=60 => "Part VI — Advanced Rust",
        _ => "Part VII — Projects",
    }
}

fn collect_chapters(chapters_dir: &Path) -> io::Result<Vec<Chapter>> {
    let mut chapters = Vec::new();

    for entry in fs::read_dir(chapters_dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("md") {
            continue;
        }

        let file_name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        if let Some(number) = chapter_number(path.file_name().unwrap_or_default()) {
            let markdown = fs::read_to_string(&path)?;
            let title = title_from_markdown(&markdown);
            let reading_minutes = reading_minutes(&markdown);
            chapters.push(Chapter {
                number,
                title,
                file_name,
                part: part_for_number(number).to_string(),
                reading_minutes,
            });
        }
    }

    chapters.sort_by_key(|chapter| chapter.number);
    Ok(chapters)
}

fn sidebar_html(chapters: &[Chapter], active: usize) -> String {
    let mut grouped: BTreeMap<&str, Vec<&Chapter>> = BTreeMap::new();
    for chapter in chapters {
        grouped
            .entry(chapter.part.as_str())
            .or_default()
            .push(chapter);
    }

    let mut result = String::new();
    result.push_str("<nav class=\"chapter-nav\" aria-label=\"Book chapters\">");

    let part_order = [
        "Welcome",
        "Part I — Foundations",
        "Part II — Creational",
        "Part III — Structural",
        "Part IV — Behavioral",
        "Part V — Modern",
        "Part VI — Advanced Rust",
        "Part VII — Projects",
    ];

    for part in part_order {
        let Some(items) = grouped.get(part) else {
            continue;
        };

        let part = items[0].part.as_str();
        let part_active = items.iter().any(|chapter| chapter.number == active);
        let open = if part_active { " open" } else { "" };
        let total = items.iter().filter(|chapter| chapter.number >= 1).count();
        result.push_str(&format!(
            "<details{} data-part=\"{}\" data-part-total=\"{}\"><summary><span class=\"part-title\">{}</span><span class=\"part-progress\">0/{}</span></summary><ol>",
            open,
            escape_html(part),
            total,
            escape_html(part),
            total
        ));
        for chapter in items {
            let current = if chapter.number == active {
                " aria-current=page"
            } else {
                ""
            };
            let href = match chapter.number {
                0 => "index.html".to_string(),
                1 => "chapter-01.html".to_string(),
                _ => format!("chapter-{:02}.html", chapter.number),
            };
            result.push_str(&format!(
                "<li><a{} href=\"{}\" data-nav-chapter=\"{}\"><span>{}</span><span class=\"nav-title\">{}</span><small class=\"nav-time\">{} min</small></a></li>",
                current,
                href,
                chapter.number,
                chapter.number,
                escape_html(&chapter.title),
                chapter.reading_minutes
            ));
        }
        result.push_str("</ol></details>");
    }

    result.push_str("</nav>");
    result
}

fn shell(title: &str, chapters: &[Chapter], active: usize, content: &str) -> String {
    let (previous, next) = (
        chapters.iter().find(|c| c.number + 1 == active),
        chapters.iter().find(|c| c.number == active + 1),
    );

    let previous_link = previous
        .map(|chapter| {
            format!(
                "<a class=\"pager previous\" href=\"{}\">← Chapter {}</a>",
                if chapter.number == 1 {
                    "index.html".to_string()
                } else {
                    format!("chapter-{:02}.html", chapter.number)
                },
                chapter.number
            )
        })
        .unwrap_or_else(|| "<span></span>".to_string());

    let next_link = next
        .map(|chapter| {
            format!(
                "<a class=\"pager next\" href=\"chapter-{:02}.html\">Chapter {} →</a>",
                chapter.number, chapter.number
            )
        })
        .unwrap_or_else(|| "<span></span>".to_string());

    let welcome_class = if active == 0 { " welcome-page" } else { "" };
    let welcome_hero = if active == 0 {
        r##"<div class="landing-hero" aria-label="Design Patterns in Rust"><div class="landing-mark" aria-hidden="true"><span>R</span></div><p class="landing-kicker">Chapter 0 · A comprehensive field guide</p><h1>Design Patterns in Rust</h1><p class="landing-subtitle">From object-oriented principles to systems-level design</p></div>"##
    } else {
        ""
    };

    format!(
        r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Design Patterns in Rust: From Object-Oriented Principles to Systems-Level Design">
<title>{title} — Design Patterns in Rust</title>
<script>
(function(){{try{{var r=JSON.parse(localStorage.getItem('rustlld.reader.v1')||'null');var t=r&&r.preferences&&r.preferences.theme;var m=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=(t==='light'||t==='dark'||t==='system')?(t==='system'?m:t):(m);}}catch(e){{document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}}}}())
</script>
<link rel="stylesheet" href="assets/styles.css">
</head>
<body data-book-chapter-count="73" data-book-reading-minutes="{total_reading_minutes}">
<a class="skip-link" href="#main-content">Skip to chapter</a>
<header class="topbar">
  <a class="brand" href="index.html" aria-label="Book home">
    <span class="brand-mark">R</span>
    <span><strong>Design Patterns in Rust</strong><small>Systems-Level Software Design</small></span>
  </a>
  <button class="search-trigger" type="button" aria-label="Search the book" aria-haspopup="dialog"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4 4"></path></svg><span>Search</span><kbd aria-hidden="true">/</kbd></button>
  <div class="header-tools">
    <button class="theme-button icon-button" id="theme-button" type="button" aria-label="Choose theme" title="Choose theme" aria-expanded="false" aria-controls="theme-menu"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"></circle><path d="M12 4a8 8 0 0 1 0 16Z"></path></svg></button>
    <button class="reader-button icon-button" id="reader-settings-button" type="button" aria-label="Reading settings" title="Reading settings" aria-expanded="false" aria-controls="reader-settings"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16M4 12h16M4 19h10"></path><path d="m17 16 3 3-3 3"></path></svg></button>
  </div>
  <button class="distraction-button icon-button" id="distraction-button" type="button" aria-label="Enter distraction-free mode" title="Distraction-free mode" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"></path></svg></button>
</header>
<div class="reading-progress" aria-hidden="true"></div>
<div class="layout">
  <aside class="sidebar" aria-label="Book navigation">{sidebar}</aside>
  <main class="content" id="main-content">
    <article class="chapter{welcome_class}" data-chapter="{active}">{welcome_hero}{content}</article>
    <nav class="chapter-pager" aria-label="Chapter navigation">{previous}{next}</nav>
  </main>
</div>
<aside class="chapter-toc" aria-label="On this page" hidden></aside>
<button class="back-to-top" type="button" aria-label="Back to top">↑</button>
<div class="reader-panel" id="reader-settings" hidden>
  <fieldset><legend>Text size</legend><div class="reader-options">
    <button class="reader-control" type="button" data-font="small" aria-pressed="false">A</button>
    <button class="reader-control" type="button" data-font="medium" aria-pressed="true">A</button>
    <button class="reader-control" type="button" data-font="large" aria-pressed="false">A</button>
  </div></fieldset>
  <fieldset><legend>Reading width</legend><div class="reader-options">
    <button class="reader-control" type="button" data-width="narrow" aria-pressed="false">N</button>
    <button class="reader-control" type="button" data-width="medium" aria-pressed="true">M</button>
    <button class="reader-control" type="button" data-width="wide" aria-pressed="false">W</button>
  </div></fieldset>
  <button class="completion-button reset-progress" type="button">Reset reading progress</button>
</div>
<div class="theme-menu" id="theme-menu" role="menu" aria-label="Theme" hidden>
  <button class="theme-option" role="menuitemradio" type="button" data-theme-option="light" aria-checked="false">Light</button>
  <button class="theme-option" role="menuitemradio" type="button" data-theme-option="system" aria-checked="true">System</button>
  <button class="theme-option" role="menuitemradio" type="button" data-theme-option="dark" aria-checked="false">Dark</button>
</div>
<dialog class="search-dialog" aria-label="Search chapters">
  <div class="search-dialog-header">
    <span>Search the book</span>
    <form method="dialog"><button class="search-close" value="cancel" type="submit" aria-label="Close search">×</button></form>
  </div>
  <form method="dialog" class="search-box">
    <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4 4"></path></svg>
    <input id="search-input" type="search" placeholder="Search chapters or concepts…" aria-label="Search chapters" autocomplete="off">
    <kbd>Esc</kbd>
  </form>
  <div id="search-results"></div>
</dialog>
<button class="focus-exit" id="focus-exit" type="button" aria-label="Exit distraction-free mode" hidden>Exit focus</button>
<script src="assets/app.js"></script>
</body>
</html>"##,
        title = escape_html(title),
        total_reading_minutes = chapters
            .iter()
            .map(|chapter| chapter.reading_minutes)
            .sum::<usize>(),
        sidebar = sidebar_html(chapters, active),
        content = content,
        previous = previous_link,
        next = next_link,
        welcome_class = welcome_class,
        welcome_hero = welcome_hero,
    )
}

fn write_page(output_dir: &Path, file_name: &str, html: &str) -> io::Result<()> {
    fs::write(output_dir.join(file_name), html)
}

fn reading_minutes(markdown: &str) -> usize {
    let mut in_fence = false;
    let mut words = 0usize;

    for line in markdown.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence || trimmed.is_empty() {
            continue;
        }

        let plain = trimmed
            .trim_start_matches('#')
            .trim_start_matches(|ch: char| {
                ch == '-' || ch == '*' || ch == '+' || ch.is_whitespace()
            })
            .chars()
            .filter(|ch| *ch == ' ' || !matches!(ch, '`' | '|' | '[' | ']' | '(' | ')' | '*' | '_'))
            .collect::<String>();

        words += plain.split_whitespace().count();
    }

    ((words as f64 / 220.0).ceil() as usize).clamp(1, usize::MAX)
}

fn main() -> io::Result<()> {
    let root = PathBuf::from(".");
    let chapters_dir = root.join("chapters");
    let output_dir = root.join("dist");

    fs::create_dir_all(output_dir.join("assets"))?;
    fs::write(output_dir.join(".nojekyll"), "")?;

    fs::write(output_dir.join("assets/styles.css"), site_css())?;
    fs::write(output_dir.join("assets/app.js"), site_js())?;

    let chapters = collect_chapters(&chapters_dir)?;
    if chapters.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "No Markdown chapters found",
        ));
    }

    let mut index: Vec<serde_json::Value> = Vec::new();

    for chapter in &chapters {
        let markdown = fs::read_to_string(chapters_dir.join(&chapter.file_name))?;
        let html = markdown_to_html(&markdown);

        let plain_title = escape_html(&chapter.title);
        let plain_text = markdown
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .collect::<Vec<_>>()
            .join(" ");

        let href = match chapter.number {
            0 => "index.html".to_string(),
            1 => "chapter-01.html".to_string(),
            _ => format!("chapter-{:02}.html", chapter.number),
        };

        index.push(serde_json::json!({
            "number": chapter.number,
            "title": chapter.title,
            "part": chapter.part,
            "href": href,
            "reading_minutes": chapter.reading_minutes,
            "text": plain_text.chars().take(5000).collect::<String>()
        }));

        let file_name = if chapter.number == 0 {
            "index.html".to_string()
        } else {
            format!("chapter-{:02}.html", chapter.number)
        };

        let page = shell(&plain_title, &chapters, chapter.number, &html);
        write_page(&output_dir, &file_name, &page)?;
    }

    fs::write(
        output_dir.join("assets/search-index.json"),
        serde_json::to_string_pretty(&index).expect("serialize search index"),
    )?;

    println!("Built {} chapters in dist/", chapters.len());
    Ok(())
}
