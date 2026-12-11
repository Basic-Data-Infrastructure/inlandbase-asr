package org.bdinetwork.marketplace.asr.email.internal;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.UncheckedIOException;
import java.io.Writer;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CopyOnWriteArrayList;

/// A plain-text SMTP relay on a free local port that offers XOAUTH2 alone, accepts every sign-in and every mail, and
/// records both.
///
/// @implNote Mailpit, the sink the other mail tests use, does not speak XOAUTH2.
final class FakeXOAuth2SmtpRelay implements AutoCloseable {

    private static final String AUTH_COMMAND = "AUTH XOAUTH2 ";
    private static final String MAIL_FROM_COMMAND = "MAIL FROM:";

    private final ServerSocket server;
    private final List<String> signIns = new CopyOnWriteArrayList<>();
    private final List<String> envelopeSenders = new CopyOnWriteArrayList<>();
    private final List<String> messages = new CopyOnWriteArrayList<>();

    FakeXOAuth2SmtpRelay() {
        try {
            server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        Thread.ofVirtual().name("fake-xoauth2-relay").start(this::acceptConnections);
    }

    int port() {
        return server.getLocalPort();
    }

    /// The decoded XOAUTH2 initial response of every sign-in, in arrival order.
    List<String> signIns() {
        return List.copyOf(signIns);
    }

    /// The `MAIL FROM` argument of every mail, in arrival order.
    List<String> envelopeSenders() {
        return List.copyOf(envelopeSenders);
    }

    /// Headers and body of every accepted mail as sent on the wire, in arrival order.
    List<String> messages() {
        return List.copyOf(messages);
    }

    private void acceptConnections() {
        while (!server.isClosed()) {
            try {
                Socket connection = server.accept();
                Thread.ofVirtual().start(() -> converse(connection));
            } catch (IOException e) {
                // The server socket was closed: the relay is stopping.
                return;
            }
        }
    }

    private void converse(Socket connection) {
        try (connection;
                var in = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8));
                var out = new OutputStreamWriter(connection.getOutputStream(), StandardCharsets.UTF_8)) {
            reply(out, "220 fake-relay ESMTP");
            for (String line = in.readLine(); line != null; line = in.readLine()) {
                String command = line.toUpperCase(Locale.ROOT);
                if (command.startsWith("EHLO")) {
                    reply(out, "250-fake-relay");
                    reply(out, "250 AUTH XOAUTH2");
                } else if (command.startsWith(AUTH_COMMAND)) {
                    signIns.add(new String(Base64.getDecoder().decode(line.substring(AUTH_COMMAND.length())),
                            StandardCharsets.UTF_8));
                    reply(out, "235 2.7.0 Authentication successful");
                } else if (command.startsWith(MAIL_FROM_COMMAND)) {
                    envelopeSenders.add(line.substring(MAIL_FROM_COMMAND.length()).trim());
                    reply(out, "250 OK");
                } else if (command.equals("DATA")) {
                    reply(out, "354 End data with <CR><LF>.<CR><LF>");
                    messages.add(readMessage(in));
                    reply(out, "250 OK");
                } else if (command.equals("QUIT")) {
                    reply(out, "221 Bye");
                    return;
                } else {
                    reply(out, "250 OK");
                }
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static String readMessage(BufferedReader in) throws IOException {
        var message = new StringBuilder();
        for (String line = in.readLine(); line != null && !line.equals("."); line = in.readLine()) {
            message.append(line).append('\n');
        }
        return message.toString();
    }

    private static void reply(Writer out, String line) throws IOException {
        out.write(line + "\r\n");
        out.flush();
    }

    @Override
    public void close() {
        try {
            server.close();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
