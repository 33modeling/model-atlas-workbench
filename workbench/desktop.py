"""Choose a QEA model and browse its relationships locally."""
import sqlite3
import tempfile
import tkinter as tk
import webbrowser
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

from trace import report


def main():
    root = tk.Tk()
    root.title("Model Atlas · 모델 추적")
    root.geometry("470x180")
    panel = ttk.Frame(root, padding=20)
    panel.pack(fill="both", expand=True)
    ttk.Label(panel, text="요구사항과 설계 요소의 연결", font=("", 16)).pack(anchor="w")
    ttk.Label(panel, text="EA 모델을 열어 연결 방향과 누락된 대상을 확인하세요.").pack(anchor="w", pady=10)

    def choose():
        source = filedialog.askopenfilename(filetypes=[("EA SQLite", "*.qea *.qeax"), ("전체 파일", "*")])
        if not source:
            return
        try:
            page = report(Path(source))
            destination = filedialog.asksaveasfilename(defaultextension=".html", initialfile="모델-추적표.html")
            if not destination:
                return
            target = Path(destination)
            if target.resolve() == Path(source).resolve():
                raise ValueError("원본 모델과 다른 파일을 선택하세요.")
            with tempfile.NamedTemporaryFile(dir=target.parent, delete=False, mode="w", encoding="utf8") as out:
                out.write(page)
            Path(out.name).replace(target)
            webbrowser.open(target.resolve().as_uri())
        except (sqlite3.Error, OSError, ValueError) as exc:
            messagebox.showerror("모델 열기 실패", str(exc))

    ttk.Button(panel, text="모델 열기", command=choose).pack(anchor="w")
    root.mainloop()


if __name__ == "__main__":
    main()
