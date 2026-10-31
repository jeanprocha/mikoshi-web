#!/usr/bin/env python3
"""O ajudante do terminal da web (servidor/terminal.ts): abre um comando dentro de um PTY de verdade e faz a ponte com o Node
por três canais, sem dependência nenhuma (o servidor da web não instala pacotes na VPS):

    stdin   o que o navegador digitou  ->  vai para o PTY
    stdout  o que o PTY escreveu       ->  vai para o navegador
    fd 3    o tamanho da janela: uma linha "<colunas> <linhas>\\n" por mudança

Uso:  terminal-pty.py <colunas> <linhas> <pasta> <comando> [argumentos...]

Quando o Node some (stdin fecha), o ajudante manda SIGHUP ao grupo do comando e, se ele não sair em poucos segundos, SIGKILL:
fechar a web nunca deixa shell órfão. O código de saída é o do comando (128 + n quando morreu por sinal).
"""

import fcntl
import os
import pty
import select
import signal
import struct
import sys
import termios
import time

ESPERA_ANTES_DO_KILL = 3.0


def tamanho(fd, colunas, linhas):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", linhas, colunas, 0, 0))


def escrever_tudo(fd, dados):
    """Escreve em um fd bloqueante (o stdout, que o Node lê o tempo todo)."""
    visao = memoryview(dados)
    while visao:
        n = os.write(fd, visao)
        visao = visao[n:]


def main():
    colunas, linhas, pasta = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
    comando = sys.argv[4:]
    if not comando:
        sys.stderr.write("faltou o comando\n")
        return 2

    ambiente = dict(os.environ)
    ambiente["TERM"] = "xterm-256color"
    ambiente["COLORTERM"] = "truecolor"
    ambiente.setdefault("LANG", "C.UTF-8")

    pid, fd = pty.fork()
    if pid == 0:
        try:
            os.chdir(pasta)
        except OSError:
            pass
        try:
            os.execvpe(comando[0], comando, ambiente)
        except OSError as erro:
            sys.stderr.write("não consegui abrir %s: %s\n" % (comando[0], erro))
        os._exit(127)

    tamanho(fd, colunas, linhas)
    os.set_blocking(fd, False)
    try:
        os.set_blocking(3, False)
        controle_aberto = True
    except OSError:
        controle_aberto = False
    entrada_aberta = True
    pendente = bytearray()
    controle = b""
    prazo = None

    while True:
        leitura = [fd]
        if entrada_aberta:
            leitura.append(0)
        if controle_aberto:
            leitura.append(3)
        escrita = [fd] if pendente else []
        pronto_leitura, pronto_escrita, _ = select.select(leitura, escrita, [], 0.5)

        if fd in pronto_leitura:
            try:
                dados = os.read(fd, 65536)
            except BlockingIOError:
                dados = None
            except OSError:
                dados = b""  # EIO: o comando fechou o terminal
            if dados == b"":
                break
            if dados:
                escrever_tudo(1, dados)

        if 0 in pronto_leitura:
            dados = os.read(0, 65536)
            if not dados:
                # o Node foi embora: encerra o grupo do comando
                entrada_aberta = False
                prazo = time.monotonic() + ESPERA_ANTES_DO_KILL
                try:
                    os.killpg(pid, signal.SIGHUP)
                except OSError:
                    pass
            else:
                pendente += dados

        if controle_aberto and 3 in pronto_leitura:
            try:
                dados = os.read(3, 4096)
            except BlockingIOError:
                dados = None
            if dados == b"":
                controle_aberto = False
            elif dados:
                controle += dados
                while b"\n" in controle:
                    linha, controle = controle.split(b"\n", 1)
                    partes = linha.split()
                    if len(partes) == 2:
                        try:
                            tamanho(fd, int(partes[0]), int(partes[1]))
                        except (ValueError, OSError):
                            pass

        if pendente and fd in pronto_escrita:
            try:
                n = os.write(fd, pendente)
                del pendente[:n]
            except BlockingIOError:
                pass
            except OSError:
                pendente.clear()

        if prazo is not None and time.monotonic() > prazo:
            try:
                os.killpg(pid, signal.SIGKILL)
            except OSError:
                pass
            prazo = None

    try:
        _, status = os.waitpid(pid, 0)
        codigo = os.waitstatus_to_exitcode(status)
    except (ChildProcessError, OSError):
        codigo = 0
    return codigo if codigo >= 0 else 128 + (-codigo)


if __name__ == "__main__":
    sys.exit(main())
