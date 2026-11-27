"""Inicia a API local: python -m clipcraft.server --port 8765"""

import argparse
import logging
import os
import sys

from dotenv import load_dotenv


def main() -> None:
    load_dotenv()
    parser = argparse.ArgumentParser(description="Servidor local do ClipCraft")
    parser.add_argument("--port", type=int, default=int(os.getenv("CLIPCRAFT_PORT", "8765")))
    parser.add_argument("--data", default=None, help="Pasta de dados (padrão: ./data)")
    args = parser.parse_args()
    if args.data:
        os.environ["CLIPCRAFT_DATA"] = args.data

    logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s",
                        datefmt="%H:%M:%S", stream=sys.stdout)

    import uvicorn

    from clipcraft.server.app import app

    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
