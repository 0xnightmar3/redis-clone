import { parseRESP, encodeRESP } from "../utils/strings";

interface Persistence<T> {
    value: T;
    expires: Date | null;
};

interface IPersistence<T> {
    [key: string]: Persistence<T>;
};

enum Command {
    Set = "set",
    Get = "get",
    Echo = "echo",
    Ping = "ping",
    Publish = "publish",
    Subscribe = "subscribe",
    Unsubscribe = "unsubscribe",
};

enum SetSubcommand {
    PX = 1,
    EX = 1000,
};

interface IMode {
    title: string;
    allowed: Command[];
};

enum Mode {
    CLI = "CLI",
    SUBSCRIBE = "SUB",
};

const modes: Record<Mode, IMode> = {
    [Mode.CLI]: {
        title: "CLI",
        allowed: [],
    },
    [Mode.SUBSCRIBE]: {
        title: "SUB",
        allowed: [Command.Subscribe, Command.Ping, Command.Publish, Command.Unsubscribe],
    },
};

interface Client {
    mode: IMode;
    subscriptions: string[];
    persistence: IPersistence<unknown>;
};

interface IClient {
    [key: string]: Client;
};

const client: IClient = {};

const initializeClient = (clientAddress: string, config: Partial<Client>) =>
    client[clientAddress] = {
        mode: config.mode || modes.CLI,
        persistence: config.persistence || {},
        subscriptions: config.subscriptions || []
    };

const setMode = (clientAddress: string, mode: IMode) =>
    client[clientAddress] ? client[clientAddress].mode = mode : initializeClient(clientAddress, { mode });

const parseSetSubcommand = (command: string): SetSubcommand => {
    if (/px/i.test(command)) return SetSubcommand.PX;
    if (/ex/i.test(command)) return SetSubcommand.EX;

    throw new Error(`Unknown set subcommand: ${command}`);
};

const parseCommand = (command: string): Command => {
    if (/set/i.test(command)) return Command.Set;
    if (/get/i.test(command)) return Command.Get;
    if (/echo/i.test(command)) return Command.Echo;
    if (/ping/i.test(command)) return Command.Ping;
    if (/publish/i.test(command)) return Command.Publish;
    if (/\bsubscribe/i.test(command)) return Command.Subscribe;
    if (/\bunsubscribe/i.test(command)) return Command.Unsubscribe;

    throw new Error(`Unknown command ${command}`);
};

const setExpire = (subcommand: SetSubcommand, delta: number): Date =>
    new Date(Date.now() + delta * subcommand);

export const commandParser = (clientCommand: string, clientAddress: string, broadcast: (_: string[], __: string, ___: string) => void): string => {
    if (!client[clientAddress]) initializeClient(clientAddress, { mode: modes.CLI });
    try {
        const parsedClientCommand = parseRESP(clientCommand).value;
        if (!(parsedClientCommand instanceof Array)) throw new Error("Requires command array!"); 
        const command = parseCommand(parsedClientCommand[0]);
        
        if (client[clientAddress].mode !== modes[Mode.CLI] && !client[clientAddress].mode.allowed.includes(command))
            throw new Error(`ERR can't execute '${command}' in ${client[clientAddress].mode.title} mode.`);

        if (command === Command.Echo) return encodeRESP(parsedClientCommand[1]);
        if (command === Command.Ping) {
            if (client[clientAddress].mode === modes[Mode.SUBSCRIBE]) return encodeRESP(["pong", ""]);
            return encodeRESP("PONG", true);
        };
        if (command === Command.Set) {
            if (parsedClientCommand.length < 3) throw new Error("SET requires at least 2 parameters!");
            const subcommand = parsedClientCommand[3] ? parseSetSubcommand(parsedClientCommand[3]) : null;

            const expires = subcommand ? setExpire(subcommand, +parsedClientCommand[4]) : null;

            client[clientAddress].persistence[parsedClientCommand[1] as string] = {
                value: parsedClientCommand[2],
                expires,
            };

            return encodeRESP("OK", true);
        };
        if (command === Command.Get) {
            const data = client[clientAddress].persistence[parsedClientCommand[1] as string];
            if (data && data.expires && data.expires.valueOf() < new Date(Date.now()).valueOf()) return encodeRESP(null);
            return encodeRESP(data.value);
        };
        if (command === Command.Subscribe) {
            if (client[clientAddress].mode !== modes[Mode.SUBSCRIBE]) setMode(clientAddress, modes.SUB);

            const data = parsedClientCommand[1] as string;
            if (!client[clientAddress].subscriptions.includes(data)) client[clientAddress].subscriptions.push(data);

            return encodeRESP(["subscribe", data, client[clientAddress].subscriptions.length]);
        };
        if (command === Command.Publish) {
            if (parsedClientCommand.length < 3) throw new Error("Publish requires 2 arguments: channel and message.");
            const [channel, message] = parsedClientCommand.slice(1);
            
            const subscribers = Object.keys(client).filter(k => client[k].subscriptions.includes(channel));
            
            broadcast(subscribers, channel, message);

            return encodeRESP(subscribers.length);
        };
        if (command === Command.Unsubscribe) {
            if (parsedClientCommand.length < 2) throw new Error("Unsub requires channel name param");
            const channel = parsedClientCommand[1];

            if (client[clientAddress].subscriptions.includes(channel))
                client[clientAddress].subscriptions.splice(client[clientAddress].subscriptions.indexOf(channel), 1);

            return encodeRESP(["unsubscribe", channel, client[clientAddress].subscriptions.length]);
        };

        return "";
    } catch (error) {
        return encodeRESP(error as Error);
    };
}
