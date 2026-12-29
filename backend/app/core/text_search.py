import unicodedata
from sqlalchemy import func


def accent_insensitive_contains(column, value: str):
    term = "".join(char for char in unicodedata.normalize("NFD", value.strip())
                   if not unicodedata.combining(char))
    term = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return func.lumefy_unaccent(column).ilike(f"%{term}%", escape="\\")
